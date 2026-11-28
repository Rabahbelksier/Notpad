import React, { useCallback, useState } from 'react';
import {
  Alert,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useNotes } from '@/context/NotesContext';
import { Feather, Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DraggableNoteList } from '@/components/DraggableNoteList';

// ─── NotesListScreen ──────────────────────────────────────────────────────────

export default function NotesListScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const {
    notes,
    deleteNote,
    exportNotes,
    importNotes,
    sortOrder,
    setSortOrder,
    reorderNotes,
  } = useNotes();

  const [search, setSearch] = useState('');
  const [showSortMenu, setShowSortMenu] = useState(false);

  const filtered = notes.filter(
    (n) =>
      n.title.toLowerCase().includes(search.toLowerCase()) ||
      n.content.toLowerCase().includes(search.toLowerCase()),
  );

  const handleNewNote = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push('/note/new');
  }, [router]);

  const handleOpenNote = useCallback(
    (id: string) => {
      router.push(`/note/${id}`);
    },
    [router],
  );

  const handleSortChange = (order: 'newest' | 'oldest' | 'alpha') => {
    setSortOrder(order);
    setShowSortMenu(false);
    Haptics.selectionAsync();
  };

  const handleManualSort = useCallback(() => {
    setShowSortMenu(false);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    reorderNotes(notes.map((note) => note.id));
  }, [notes, reorderNotes]);

  const handleDeleteNote = useCallback((note: { id: string; title: string }) => {
    Alert.alert('Delete Note', 'Are you sure you want to delete this note?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => deleteNote(note.id),
      },
    ]);
  }, [deleteNote]);

  const topPad = Platform.OS === 'web' ? 67 : insets.top;
  const bottomPad = 100 + (Platform.OS === 'web' ? 34 : insets.bottom);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* ── Header ── */}
      <View
        style={[
          styles.header,
          {
            paddingTop: topPad + 12,
            backgroundColor: colors.background,
            borderBottomColor: colors.border,
          },
        ]}
      >
        <Text
          style={[styles.headerTitle, { color: colors.foreground, fontFamily: 'Inter_700Bold' }]}
        >
          Notepad
        </Text>

        <View style={styles.headerActions}>
          <TouchableOpacity
            onPress={() => importNotes()}
            style={styles.iconBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Feather name="upload" size={20} color={colors.mutedForeground} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => exportNotes()}
            style={styles.iconBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Feather name="download" size={20} color={colors.mutedForeground} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={handleManualSort}
            style={styles.iconBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityLabel="Switch to manual order"
          >
            <Feather
              name="list"
              size={20}
              color={sortOrder === 'manual' ? colors.primary : colors.mutedForeground}
            />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setShowSortMenu((v) => !v)}
            style={styles.iconBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Feather
              name="sliders"
              size={20}
              color={
                sortOrder !== 'newest' && sortOrder !== 'manual'
                  ? colors.primary
                  : colors.mutedForeground
              }
            />
          </TouchableOpacity>
        </View>
      </View>

      {/* ── Sort menu ── */}
      {showSortMenu && (
        <View
          style={[
            styles.sortMenu,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              shadowColor: colors.foreground,
            },
          ]}
        >
          {(['newest', 'oldest', 'alpha'] as const).map((opt) => (
            <TouchableOpacity
              key={opt}
              onPress={() => handleSortChange(opt)}
              style={[
                styles.sortOption,
                { borderBottomColor: colors.border },
                opt === sortOrder && { backgroundColor: colors.muted },
              ]}
            >
              <Text
                style={[
                  styles.sortOptionText,
                  {
                    color: opt === sortOrder ? colors.primary : colors.foreground,
                    fontFamily:
                      opt === sortOrder ? 'Inter_600SemiBold' : 'Inter_400Regular',
                  },
                ]}
              >
                {opt === 'newest'
                  ? 'Newest First'
                  : opt === 'oldest'
                  ? 'Oldest First'
                  : 'Alphabetical'}
              </Text>
              {opt === sortOrder && (
                <Feather name="check" size={14} color={colors.primary} />
              )}
            </TouchableOpacity>
          ))}
        </View>
      )}

      {/* ── Search bar ── */}
      <View style={[styles.searchContainer, { backgroundColor: colors.background }]}>
        <View
          style={[
            styles.searchBar,
            { backgroundColor: colors.muted, borderRadius: colors.radius },
          ]}
        >
          <Ionicons
            name="search"
            size={16}
            color={colors.mutedForeground}
            style={styles.searchIcon}
          />
          <TextInput
            style={[
              styles.searchInput,
              { color: colors.foreground, fontFamily: 'Inter_400Regular' },
            ]}
            placeholder="Search notes..."
            placeholderTextColor={colors.mutedForeground}
            value={search}
            onChangeText={setSearch}
            clearButtonMode="while-editing"
          />
          {search.length > 0 && Platform.OS !== 'ios' && (
            <TouchableOpacity onPress={() => setSearch('')} style={styles.clearBtn}>
              <Ionicons name="close-circle" size={16} color={colors.mutedForeground} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* ── Reorder hint ── */}
      {!search.trim() && (
        <View style={[styles.reorderHint, { backgroundColor: colors.muted }]}>
          <Feather name="menu" size={14} color={colors.mutedForeground} />
          <Text
            style={[
              styles.reorderHintText,
              { color: colors.mutedForeground, fontFamily: 'Inter_400Regular' },
            ]}
          >
            Long press a note, then drag to reorder
          </Text>
        </View>
      )}

      {/* ── Notes list ── */}
      {filtered.length === 0 ? (
        <View style={styles.emptyState}>
          <Feather name="book-open" size={48} color={colors.border} />
          <Text
            style={[
              styles.emptyTitle,
              { color: colors.foreground, fontFamily: 'Inter_600SemiBold' },
            ]}
          >
            {search ? 'No results found' : 'No notes yet'}
          </Text>
          <Text
            style={[
              styles.emptySubtitle,
              { color: colors.mutedForeground, fontFamily: 'Inter_400Regular' },
            ]}
          >
            {search
              ? 'Try a different search term'
              : 'Tap the pencil to create your first note'}
          </Text>
        </View>
      ) : (
        <DraggableNoteList
          notes={filtered}
          onPress={(note) => handleOpenNote(note.id)}
          onDelete={handleDeleteNote}
          onReorder={reorderNotes}
          canDrag={!search.trim()}
          bottomPad={bottomPad}
        />
      )}

      {/* ── New note button ── */}
      <TouchableOpacity
        onPress={handleNewNote}
        style={[
          styles.fab,
          {
            backgroundColor: colors.primary,
            bottom: 28 + (Platform.OS === 'web' ? 34 : insets.bottom),
            shadowColor: colors.primary,
          },
        ]}
        activeOpacity={0.85}
      >
        <Feather name="edit-2" size={22} color="#FFFFFF" />
      </TouchableOpacity>
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitle: { fontSize: 28, letterSpacing: -0.5 },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  iconBtn: { padding: 8 },
  sortMenu: {
    position: 'absolute',
    top: 100,
    right: 16,
    zIndex: 100,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 8,
    minWidth: 180,
  },
  sortOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sortOptionText: { fontSize: 14 },
  searchContainer: {
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    height: 40,
  },
  searchIcon: { marginRight: 8 },
  searchInput: { flex: 1, fontSize: 15, height: 40 },
  clearBtn: { padding: 4 },
  reorderHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginHorizontal: 16,
    marginVertical: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  reorderHintText: { fontSize: 13 },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 120,
    gap: 12,
  },
  emptyTitle: { fontSize: 18, marginTop: 8 },
  emptySubtitle: { fontSize: 14, textAlign: 'center', paddingHorizontal: 40 },
  fab: {
    position: 'absolute',
    right: 24,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 8,
  },
});
