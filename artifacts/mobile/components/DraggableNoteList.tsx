/**
 * DraggableNoteList — drag-to-reorder note list.
 *
 * Implementation notes:
 * - Each note card owns a PanResponder that only activates after a long press.
 * - `indexRef.current = index` is updated on every render so PanResponder callbacks
 *   always see the current index without going stale.
 * - `dragHandlersRef` is a ref to a plain object; the parent updates its `.current`
 *   every render so the PanResponder callbacks also always have the freshest handlers.
 * - During drag we swap items immediately in the array. React keeps each item mounted
 *   by `key={note.id}`, so the PanResponder stays attached to the right component.
 * - Target index is computed as: round(originalIndex + totalDy / ITEM_HEIGHT),
 *   which is reliable without needing screen-coordinate measurement.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { type Note } from '@/context/NotesContext';
import { useColors } from '@/hooks/useColors';
import * as Haptics from 'expo-haptics';

// ─── Constants ────────────────────────────────────────────────────────────────

export const DRAGGABLE_ITEM_HEIGHT = 68;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatDate(ts: number): string {
  const d = new Date(ts);
  return (
    `${d.getFullYear()}/` +
    `${String(d.getMonth() + 1).padStart(2, '0')}/` +
    `${String(d.getDate()).padStart(2, '0')} ` +
    `${String(d.getHours()).padStart(2, '0')}:` +
    `${String(d.getMinutes()).padStart(2, '0')}`
  );
}

// ─── DragHandlers (shared between parent and child via ref) ───────────────────

interface DragHandlers {
  onGrant: (index: number) => void;
  /** dy = gestureState.dy (total displacement from touch-start) */
  onMove: (dy: number) => void;
  onRelease: () => void;
  onTerminate: () => void;
}

// ─── DraggableNoteRow ──────────────────────────────────────────────────────────

interface DraggableNoteRowProps {
  note: Note;
  index: number;
  canDrag: boolean;
  isDragging: boolean;
  colors: ReturnType<typeof useColors>;
  dragHandlersRef: React.MutableRefObject<DragHandlers>;
  onPress: () => void;
  onDelete: () => void;
}

function DraggableNoteRow({
  note,
  index,
  canDrag,
  isDragging,
  colors,
  dragHandlersRef,
  onPress,
  onDelete,
}: DraggableNoteRowProps) {
  const indexRef = useRef(index);
  indexRef.current = index;
  const dragReadyRef = useRef(false);
  const canDragRef = useRef(canDrag);
  canDragRef.current = canDrag;

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: () => canDragRef.current && dragReadyRef.current,
      onMoveShouldSetPanResponderCapture: () =>
        canDragRef.current && dragReadyRef.current,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        dragHandlersRef.current.onGrant(indexRef.current);
      },
      onPanResponderMove: (_e, gs) => {
        dragHandlersRef.current.onMove(gs.dy);
      },
      onPanResponderRelease: () => {
        dragReadyRef.current = false;
        dragHandlersRef.current.onRelease();
      },
      onPanResponderTerminate: () => {
        dragReadyRef.current = false;
        dragHandlersRef.current.onTerminate();
      },
    }),
  ).current;

  return (
    <Animated.View {...panResponder.panHandlers} style={styles.gestureContainer}>
      <Pressable
        onPress={onPress}
        onPressIn={() => {
          dragReadyRef.current = false;
        }}
        onLongPress={() => {
          if (!canDrag) return;
          dragReadyRef.current = true;
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        }}
        delayLongPress={450}
        style={({ pressed }) => [
          styles.item,
          pressed && !isDragging && styles.pressed,
        ]}
        accessibilityRole="button"
        accessibilityLabel={`${note.title || 'Untitled'}. Long press and drag to reorder.`}
        testID={`note-card-${note.id}`}
      >
        <View style={styles.noteContent}>
          <Text
            style={[styles.noteTitle, { color: colors.foreground }]}
            numberOfLines={1}
          >
            {note.title || 'Untitled'}
          </Text>
          <Text style={[styles.noteDate, { color: colors.mutedForeground }]}>
            {formatDate(note.updatedAt)}
          </Text>
        </View>
        <TouchableOpacity
          onPress={onDelete}
          style={styles.deleteButton}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel={`Delete ${note.title || 'Untitled'}`}
          testID={`delete-note-${note.id}`}
        >
          <Feather name="trash-2" size={17} color={colors.mutedForeground} />
        </TouchableOpacity>
        <Feather name="chevron-right" size={16} color={colors.border} />
      </Pressable>
    </Animated.View>
  );
}

// ─── DraggableNoteList ────────────────────────────────────────────────────────

interface Props {
  notes: Note[];
  onReorder: (ids: string[]) => void;
  onPress: (note: Note) => void;
  onDelete: (note: Note) => void;
  canDrag?: boolean;
  bottomPad: number;
}

export function DraggableNoteList({
  notes,
  onReorder,
  onPress,
  onDelete,
  canDrag = true,
  bottomPad,
}: Props) {
  const colors = useColors();

  // Internal ordered list (may differ from `notes` prop mid-drag)
  const [items, setItems] = useState<Note[]>(notes);
  const itemsRef = useRef<Note[]>(notes);

  // Drag state (all in refs — no stale closures in PanResponder callbacks)
  const isDragging = useRef(false);
  const draggingOriginalIndex = useRef(-1); // index at the moment of grant — never changes during drag
  const draggingCurrentIndex = useRef(-1); // tracks the item's current position after swaps
  const [draggingNoteId, setDraggingNoteId] = useState<string | null>(null);

  // Scale animation for the "picked up" item
  const scaleAnim = useRef(new Animated.Value(1)).current;

  // Sync items when notes change externally (e.g. delete from elsewhere)
  useEffect(() => {
    if (!isDragging.current) {
      itemsRef.current = notes;
      setItems(notes);
    }
  }, [notes]);

  // ─── Drag logic (kept in a ref so PanResponder callbacks are always fresh) ──

  const dragHandlers = useCallback((): DragHandlers => ({
    onGrant: (index) => {
      isDragging.current = true;
      draggingOriginalIndex.current = index;
      draggingCurrentIndex.current = index;
      setDraggingNoteId(itemsRef.current[index]?.id ?? null);
      Animated.spring(scaleAnim, {
        toValue: 1.03,
        useNativeDriver: true,
        speed: 60,
        bounciness: 4,
      }).start();
    },

    onMove: (dy) => {
      if (!isDragging.current) return;

      // Compute target index purely from original position + total displacement
      const rawTarget =
        draggingOriginalIndex.current + dy / DRAGGABLE_ITEM_HEIGHT;
      const newTarget = Math.max(
        0,
        Math.min(
          itemsRef.current.length - 1,
          Math.round(rawTarget),
        ),
      );

      if (newTarget !== draggingCurrentIndex.current) {
        const newItems = [...itemsRef.current];
        const [moved] = newItems.splice(draggingCurrentIndex.current, 1);
        newItems.splice(newTarget, 0, moved);
        itemsRef.current = newItems;
        draggingCurrentIndex.current = newTarget;
        setItems([...newItems]);
      }
    },

    onRelease: () => {
      if (!isDragging.current) return;
      const didReorder =
        draggingOriginalIndex.current !== draggingCurrentIndex.current;
      isDragging.current = false;
      setDraggingNoteId(null);
      Animated.spring(scaleAnim, {
        toValue: 1,
        useNativeDriver: true,
        speed: 60,
        bounciness: 4,
      }).start();
      if (didReorder) {
        onReorder(itemsRef.current.map((n) => n.id));
      }
      draggingOriginalIndex.current = -1;
      draggingCurrentIndex.current = -1;
    },

    onTerminate: () => {
      isDragging.current = false;
      draggingOriginalIndex.current = -1;
      draggingCurrentIndex.current = -1;
      setDraggingNoteId(null);
      scaleAnim.setValue(1);
      itemsRef.current = notes;
      setItems(notes);
    },
  }), [notes, onReorder, scaleAnim]);

  // Keep dragHandlersRef always fresh every render
  const dragHandlersRef = useRef<DragHandlers>(dragHandlers());
  dragHandlersRef.current = dragHandlers();

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      scrollEnabled={!draggingNoteId}
      contentContainerStyle={{ paddingBottom: bottomPad }}
    >
      {items.map((note, index) => {
        const isDraggingThis = note.id === draggingNoteId;
        return (
          <Animated.View
            key={note.id}
            style={[
              styles.itemContainer,
              {
                borderBottomColor: colors.border,
                backgroundColor: isDraggingThis ? colors.muted : colors.background,
              },
              isDraggingThis && {
                transform: [{ scale: scaleAnim }],
                opacity: 0.8,
                // Slight elevation effect on iOS / shadow
                shadowColor: colors.foreground,
                shadowOffset: { width: 0, height: 4 },
                shadowOpacity: 0.12,
                shadowRadius: 8,
                elevation: 6,
              },
            ]}
          >
            <DraggableNoteRow
              note={note}
              index={index}
              canDrag={canDrag}
              isDragging={isDraggingThis}
              colors={colors}
              dragHandlersRef={dragHandlersRef}
              onPress={() => onPress(note)}
              onDelete={() => onDelete(note)}
            />
          </Animated.View>
        );
      })}
    </ScrollView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  itemContainer: {
    height: DRAGGABLE_ITEM_HEIGHT,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  item: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  gestureContainer: { flex: 1 },
  pressed: { opacity: 0.72 },
  noteContent: { flex: 1 },
  noteTitle: { fontSize: 16, marginBottom: 3, fontFamily: 'Inter_600SemiBold' },
  noteDate: { fontSize: 13, fontFamily: 'Inter_400Regular' },
  deleteButton: {
    padding: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
