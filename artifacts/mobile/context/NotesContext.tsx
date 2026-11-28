import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import { Alert, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import JSZip from 'jszip';
// Static imports — dynamic-import with .default was the root cause of export/import failures.
// expo-file-system v19 moved cacheDirectory & EncodingType to the /legacy subpath.
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface NoteFormat {
  textColor?: string | null;
  fontSize?: number;
  fontWeight?: 'normal' | 'bold';
}

export interface Note extends NoteFormat {
  id: string;
  title: string;
  content: string;
  contentHtml?: string;
  createdAt: number;
  updatedAt: number;
}

export type SortOrder = 'newest' | 'oldest' | 'alpha' | 'manual';

interface NotesContextValue {
  notes: Note[];
  addNote: (title: string, content: string, format?: NoteFormat, contentHtml?: string) => Note;
  updateNote: (
    id: string,
    title: string,
    content: string,
    format?: NoteFormat,
    contentHtml?: string,
  ) => void;
  deleteNote: (id: string) => void;
  exportNotes: () => Promise<void>;
  importNotes: () => Promise<void>;
  sortOrder: SortOrder;
  setSortOrder: (order: SortOrder) => void;
  reorderNotes: (ids: string[]) => void;
}

// ─── Storage ──────────────────────────────────────────────────────────────────

const STORAGE_KEY = '@notepad_notes_v1';
const SORT_ORDER_KEY = '@notepad_sort_order_v1';

function generateId(): string {
  return Date.now().toString() + Math.random().toString(36).substr(2, 9);
}

// ─── Context ──────────────────────────────────────────────────────────────────

const NotesContext = createContext<NotesContextValue | undefined>(undefined);

export function NotesProvider({ children }: { children: React.ReactNode }) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [sortOrder, setSortOrder] = useState<SortOrder>('manual');
  const [storageReady, setStorageReady] = useState(false);

  useEffect(() => {
    let mounted = true;
    Promise.all([
      AsyncStorage.getItem(STORAGE_KEY),
      AsyncStorage.getItem(SORT_ORDER_KEY),
    ]).then(([rawNotes, rawSortOrder]) => {
      if (!mounted) return;
      if (rawNotes) {
        try {
          setNotes(JSON.parse(rawNotes));
        } catch {}
      }
      if (
        rawSortOrder === 'newest' ||
        rawSortOrder === 'oldest' ||
        rawSortOrder === 'alpha' ||
        rawSortOrder === 'manual'
      ) {
        setSortOrder(rawSortOrder);
      }
      setStorageReady(true);
    }).catch(() => {
      if (mounted) setStorageReady(true);
    });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (storageReady) AsyncStorage.setItem(SORT_ORDER_KEY, sortOrder);
  }, [sortOrder, storageReady]);

  const persist = useCallback((updated: Note[]) => {
    setNotes(updated);
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  }, []);

  // ─── CRUD ──────────────────────────────────────────────────────────────────

  const addNote = useCallback(
    (title: string, content: string, format?: NoteFormat, contentHtml?: string): Note => {
      const note: Note = {
        id: generateId(),
        title,
        content,
        ...(contentHtml !== undefined ? { contentHtml } : {}),
        createdAt: Date.now(),
        updatedAt: Date.now(),
        ...format,
      };
      persist([note, ...notes]);
      return note;
    },
    [notes, persist],
  );

  const updateNote = useCallback(
    (
      id: string,
      title: string,
      content: string,
      format?: NoteFormat,
      contentHtml?: string,
    ) => {
      const updated = notes.map((n) =>
        n.id === id
          ? {
              ...n,
              title,
              content,
              ...(contentHtml !== undefined ? { contentHtml } : {}),
              updatedAt: Date.now(),
              ...(format ?? {}),
            }
          : n,
      );
      persist(updated);
    },
    [notes, persist],
  );

  const deleteNote = useCallback(
    (id: string) => {
      persist(notes.filter((n) => n.id !== id));
    },
    [notes, persist],
  );

  // ─── Reorder ───────────────────────────────────────────────────────────────

  const reorderNotes = useCallback(
    (ids: string[]) => {
      const map = new Map(notes.map((n) => [n.id, n]));
      const reordered = ids.map((id) => map.get(id)).filter((n): n is Note => !!n);
      // Append any notes not present in the new order (safety net)
      const idsSet = new Set(ids);
      const remainder = notes.filter((n) => !idsSet.has(n.id));
      persist([...reordered, ...remainder]);
      setSortOrder('manual');
    },
    [notes, persist],
  );

  // ─── Export ────────────────────────────────────────────────────────────────

  const exportNotes = useCallback(async () => {
    try {
      const zip = new JSZip();
      zip.file('notes.json', JSON.stringify(notes, null, 2));

      if (Platform.OS === 'web') {
        const blob = await zip.generateAsync({ type: 'blob' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'notepad_backup.zip';
        a.click();
        URL.revokeObjectURL(url);
      } else {
        const base64 = await zip.generateAsync({ type: 'base64' });
        const fileUri = FileSystem.cacheDirectory + 'notepad_backup.zip';
        await FileSystem.writeAsStringAsync(fileUri, base64, {
          encoding: FileSystem.EncodingType.Base64,
        });
        const canShare = await Sharing.isAvailableAsync();
        if (canShare) {
          await Sharing.shareAsync(fileUri, {
            mimeType: 'application/zip',
            dialogTitle: 'Export Notes Backup',
            UTI: 'public.zip-archive',
          });
        } else {
          Alert.alert('Export', 'Saved to: ' + fileUri);
        }
      }
    } catch (err) {
      Alert.alert('Export Failed', String(err));
    }
  }, [notes]);

  // ─── Import ────────────────────────────────────────────────────────────────

  const importNotes = useCallback(async () => {
    try {
      const merge = (imported: Note[]) => {
        const merged = [...imported];
        for (const existing of notes) {
          if (!merged.find((n) => n.id === existing.id)) merged.push(existing);
        }
        if (sortOrder !== 'manual') {
          merged.sort((a, b) => b.updatedAt - a.updatedAt);
        }
        persist(merged);
        Alert.alert('Import Successful', `Imported ${imported.length} notes.`);
      };

      if (Platform.OS === 'web') {
        await new Promise<void>((resolve, reject) => {
          const input = document.createElement('input');
          input.type = 'file';
          input.accept = '.zip,application/zip';
          input.onchange = async (e) => {
            const file = (e.target as HTMLInputElement).files?.[0];
            if (!file) { resolve(); return; }
            try {
              const ab = await file.arrayBuffer();
              const zip = await JSZip.loadAsync(ab);
              const jsonFile = zip.file('notes.json');
              if (!jsonFile) { reject(new Error('Invalid backup: notes.json not found')); return; }
              const json = await jsonFile.async('string');
              merge(JSON.parse(json));
              resolve();
            } catch (err) {
              reject(err);
            }
          };
          input.click();
        });
      } else {
        const result = await DocumentPicker.getDocumentAsync({
          type: ['application/zip', 'application/octet-stream'],
          copyToCacheDirectory: true,
        });
        if (result.canceled) return;
        const uri = result.assets[0].uri;
        const base64 = await FileSystem.readAsStringAsync(uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        const zip = await JSZip.loadAsync(base64, { base64: true });
        const jsonFile = zip.file('notes.json');
        if (!jsonFile) throw new Error('Invalid backup: notes.json not found');
        const json = await jsonFile.async('string');
        merge(JSON.parse(json));
      }
    } catch (err) {
      Alert.alert('Import Failed', String(err));
    }
  }, [notes, persist, sortOrder]);

  // ─── Sorted view ───────────────────────────────────────────────────────────

  const sortedNotes =
    sortOrder === 'manual'
      ? [...notes]
      : [...notes].sort((a, b) => {
          if (sortOrder === 'newest') return b.updatedAt - a.updatedAt;
          if (sortOrder === 'oldest') return a.updatedAt - b.updatedAt;
          return (a.title || 'Untitled').localeCompare(b.title || 'Untitled');
        });

  return (
    <NotesContext.Provider
      value={{
        notes: sortedNotes,
        addNote,
        updateNote,
        deleteNote,
        exportNotes,
        importNotes,
        sortOrder,
        setSortOrder,
        reorderNotes,
      }}
    >
      {children}
    </NotesContext.Provider>
  );
}

export function useNotes() {
  const ctx = useContext(NotesContext);
  if (!ctx) throw new Error('useNotes must be used inside NotesProvider');
  return ctx;
}
