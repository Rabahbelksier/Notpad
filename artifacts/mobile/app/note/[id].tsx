import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import { useColors } from '@/hooks/useColors';
import { useNotes, type NoteFormat } from '@/context/NotesContext';
import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RichNoteEditor, type RichNoteEditorHandle } from '@/components/RichNoteEditor';

// ─── Constants ────────────────────────────────────────────────────────────────

const TOOLBAR_HEIGHT = 52;

const FONT_SIZES: { label: string; value: number }[] = [
  { label: 'S', value: 14 },
  { label: 'M', value: 16 },
  { label: 'L', value: 20 },
  { label: 'XL', value: 24 },
];

/** null = follow theme color */
const TEXT_COLORS: (string | null)[] = [
  null,
  '#E53E3E',
  '#DD6B20',
  '#D69E2E',
  '#38A169',
  '#3182CE',
  '#805AD5',
  '#D53F8C',
];

function legacyTextToHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/\n/g, '<br>');
}

// ─── Screen ───────────────────────────────────────────────────────────────────

export default function NoteEditorScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { notes, addNote, updateNote } = useNotes();

  const isNew = id === 'new';
  const existing = isNew ? null : (notes.find((n) => n.id === id) ?? null);

  // ── Editor state ────────────────────────────────────────────────────────────
  const [title, setTitle] = useState(existing?.title ?? '');
  const [content, setContent] = useState(existing?.content ?? '');
  const [contentHtml, setContentHtml] = useState(
    existing?.contentHtml ?? legacyTextToHtml(existing?.content ?? ''),
  );
  const [editorHeight, setEditorHeight] = useState(300);
  const [noteId, setNoteId] = useState<string | null>(isNew ? null : (id ?? null));
  const editorRef = useRef<RichNoteEditorHandle>(null);

  // ── Format state (initialised from existing note) ───────────────────────────
  const textColor = existing?.textColor ?? null;
  const fontSize = existing?.fontSize ?? 16;
  const fontWeight = existing?.fontWeight ?? 'normal';
  const [activeColor, setActiveColor] = useState<string | null>(
    existing?.textColor ?? null,
  );
  const [activeFontSize, setActiveFontSize] = useState<number>(
    existing?.fontSize ?? 16,
  );
  const [activeBold, setActiveBold] = useState(existing?.fontWeight === 'bold');

  // ── Unsaved-changes tracking ─────────────────────────────────────────────────
  // We capture the original state at mount time so we can compare on back-press.
  const originalTitle = useRef(existing?.title ?? '');
  const originalContent = useRef(existing?.content ?? '');
  const originalHtml = useRef(
    existing?.contentHtml ?? legacyTextToHtml(existing?.content ?? ''),
  );
  const originalFormat = useRef<NoteFormat>({
    textColor: existing?.textColor ?? null,
    fontSize: existing?.fontSize ?? 16,
    fontWeight: existing?.fontWeight ?? 'normal',
  });
  // Set to true after an explicit save so the back-press never re-triggers the dialog.
  const savedRef = useRef(false);

  const titleRef = useRef<TextInput>(null);

  useEffect(() => {
    if (isNew) {
      setTimeout(() => titleRef.current?.focus(), 300);
    }
  }, [isNew]);

  // ── Keyboard offset for the formatting toolbar ───────────────────────────────
  // height is a SharedValue: 0 when hidden, -keyboardHeight when shown.
  // We negate it so the toolbar lifts up by the keyboard height.
  const { height: kbHeight } = useReanimatedKeyboardAnimation();
  const toolbarStyle = useAnimatedStyle(() => ({
    bottom: -kbHeight.value,
  }));

  // ── Helpers ──────────────────────────────────────────────────────────────────

  const currentFormat = useCallback(
    (): NoteFormat => ({ textColor, fontSize, fontWeight }),
    [textColor, fontSize, fontWeight],
  );

  const hasChanges = useCallback(() => {
    return (
      title !== originalTitle.current ||
      content !== originalContent.current ||
      contentHtml !== originalHtml.current ||
      textColor !== originalFormat.current.textColor ||
      fontSize !== originalFormat.current.fontSize ||
      fontWeight !== originalFormat.current.fontWeight
    );
  }, [title, content, contentHtml, textColor, fontSize, fontWeight]);

  const handleSave = useCallback(() => {
    if (!title.trim() && !content.trim()) {
      router.back();
      return;
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const format = currentFormat();
    if (noteId) {
      updateNote(noteId, title.trim() || 'Untitled', content, format, contentHtml);
    } else {
      const note = addNote(title.trim() || 'Untitled', content, format, contentHtml);
      setNoteId(note.id);
    }
    savedRef.current = true;
    router.back();
  }, [title, content, contentHtml, noteId, addNote, updateNote, router, currentFormat]);

  const handleShare = useCallback(async () => {
    const shareText = title ? `${title}\n\n${content}` : content;
    if (!shareText.trim()) {
      Alert.alert('Nothing to share', 'Write something first.');
      return;
    }
    try {
      await Share.share({ message: shareText, title: title || 'Note' });
    } catch {}
  }, [title, content]);

  const handleBackPress = useCallback(() => {
    if (!savedRef.current && hasChanges() && (title.trim() || content.trim())) {
      Alert.alert('Save Note', 'Do you want to save your changes?', [
        { text: 'Discard', style: 'destructive', onPress: () => router.back() },
        { text: 'Save', onPress: handleSave },
      ]);
    } else {
      router.back();
    }
  }, [savedRef, hasChanges, title, content, router, handleSave]);

  // ── Default style for text without inline formatting ─────────────────────────
  const contentColor = textColor ?? colors.foreground;

  const topPad = Platform.OS === 'web' ? 67 : insets.top;
  const bottomPad = Platform.OS === 'web' ? 34 : insets.bottom;

  // ─── Render ─────────────────────────────────────────────────────────────────

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* ── Header ── */}
      <View
        style={[
          styles.header,
          {
            paddingTop: topPad + 10,
            backgroundColor: colors.background,
            borderBottomColor: colors.border,
          },
        ]}
      >
        <TouchableOpacity
          onPress={handleBackPress}
          style={styles.backBtn}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Feather name="chevron-left" size={24} color={colors.foreground} />
        </TouchableOpacity>

        <Text
          style={[
            styles.headerLabel,
            { color: colors.mutedForeground, fontFamily: 'Inter_500Medium' },
          ]}
          numberOfLines={1}
        >
          {isNew ? 'New Note' : 'Edit Note'}
        </Text>

        <View style={styles.headerRight}>
          <TouchableOpacity
            onPress={handleShare}
            style={styles.iconBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Feather name="share" size={20} color={colors.mutedForeground} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={handleSave}
            style={[styles.saveBtn, { backgroundColor: colors.primary }]}
            activeOpacity={0.8}
          >
            <Feather name="save" size={18} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      </View>

      {/* ── Editor area ── */}
      <KeyboardAwareScrollView
        style={styles.scrollView}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: TOOLBAR_HEIGHT + 20 + bottomPad },
        ]}
        keyboardShouldPersistTaps="handled"
        bottomOffset={TOOLBAR_HEIGHT + 20}
        showsVerticalScrollIndicator={false}
      >
        <TextInput
          ref={titleRef}
          style={[
            styles.titleInput,
            {
              color: colors.foreground,
              fontFamily: 'Inter_700Bold',
              borderBottomColor: colors.border,
              writingDirection: 'auto',
              textAlign: 'auto',
            },
          ]}
          placeholder="Title"
          placeholderTextColor={colors.mutedForeground}
          value={title}
          onChangeText={setTitle}
          returnKeyType="next"
          multiline={false}
          maxLength={200}
        />
        <RichNoteEditor
          key={noteId ?? 'new'}
          ref={editorRef}
          initialHtml={contentHtml}
          color={contentColor}
          fontSize={fontSize}
          fontWeight={fontWeight}
          onChange={(html, text) => {
            setContentHtml(html);
            setContent(text);
          }}
          onHeightChange={setEditorHeight}
          style={[styles.contentInput, { height: editorHeight }]}
        />
      </KeyboardAwareScrollView>

      {/* ── Formatting toolbar (floats above keyboard) ── */}
      <Animated.View
        style={[
          styles.toolbar,
          {
            backgroundColor: colors.card,
            borderTopColor: colors.border,
          },
          toolbarStyle,
        ]}
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.toolbarInner}
          keyboardShouldPersistTaps="always"
        >
          {/* Color swatches */}
          {TEXT_COLORS.map((c, i) => (
            <TouchableOpacity
              key={i}
              onPress={() => {
                setActiveColor(c);
                editorRef.current?.execute({
                  type: 'color',
                  value: c ?? colors.foreground,
                });
              }}
              style={[
                styles.colorSwatch,
                {
                  backgroundColor: c ?? colors.foreground,
                  borderColor:
                    activeColor === c
                      ? colors.primary
                      : colors.border,
                  borderWidth: activeColor === c ? 2.5 : 1,
                },
              ]}
            />
          ))}

          <View style={[styles.divider, { backgroundColor: colors.border }]} />

          {/* Font size */}
          {FONT_SIZES.map((fs) => (
            <TouchableOpacity
              key={fs.value}
              onPress={() => {
                setActiveFontSize(fs.value);
                editorRef.current?.execute({ type: 'fontSize', value: fs.value });
              }}
              style={[
                styles.toolbarBtn,
                activeFontSize === fs.value && {
                  backgroundColor: colors.primary,
                  borderColor: colors.primary,
                },
                { borderColor: colors.border },
              ]}
            >
              <Text
                style={{
                  fontSize: 12,
                  fontFamily: 'Inter_600SemiBold',
                  color: activeFontSize === fs.value ? '#FFFFFF' : colors.mutedForeground,
                }}
              >
                {fs.label}
              </Text>
            </TouchableOpacity>
          ))}

          <View style={[styles.divider, { backgroundColor: colors.border }]} />

          {/* Bold */}
          <TouchableOpacity
            onPress={() => {
              setActiveBold((bold) => !bold);
              editorRef.current?.execute({ type: 'bold' });
            }}
            style={[
              styles.toolbarBtn,
              activeBold && {
                backgroundColor: colors.primary,
                borderColor: colors.primary,
              },
              { borderColor: colors.border },
            ]}
          >
            <Text
              style={{
                fontSize: 14,
                fontFamily: 'Inter_700Bold',
                color: activeBold ? '#FFFFFF' : colors.mutedForeground,
              }}
            >
              B
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => editorRef.current?.execute({ type: 'italic' })}
            style={[styles.toolbarBtn, { borderColor: colors.border }]}
            accessibilityLabel="Italic"
          >
            <Text style={{ fontSize: 14, fontStyle: 'italic', color: colors.mutedForeground }}>
              I
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => editorRef.current?.execute({ type: 'underline' })}
            style={[styles.toolbarBtn, { borderColor: colors.border }]}
            accessibilityLabel="Underline"
          >
            <Text style={{ fontSize: 14, textDecorationLine: 'underline', color: colors.mutedForeground }}>
              U
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </Animated.View>
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  backBtn: { padding: 4 },
  headerLabel: {
    flex: 1,
    fontSize: 15,
    textAlign: 'center',
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconBtn: { padding: 6 },
  saveBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollView: { flex: 1 },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 20,
  },
  titleInput: {
    fontSize: 24,
    marginBottom: 16,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    minHeight: 44,
  },
  contentInput: { minHeight: 300 },
  // Toolbar
  toolbar: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: TOOLBAR_HEIGHT,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  toolbarInner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    gap: 8,
    height: TOOLBAR_HEIGHT,
  },
  colorSwatch: {
    width: 24,
    height: 24,
    borderRadius: 12,
  },
  divider: {
    width: 1,
    height: 24,
    marginHorizontal: 4,
  },
  toolbarBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
