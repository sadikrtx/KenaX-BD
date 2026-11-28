import React, { useState, useRef, useCallback, useEffect } from 'react';
import type { ResolvedTreeNode } from '../../../utils/categoryTaxonomy';

export interface ActiveTouchDrag {
  node: ResolvedTreeNode;
  pointerX: number;
  pointerY: number;
  overNodeId: string | null;
  overIndex: number | null;
  dropPosition: 'before' | 'after' | null;
}

export interface SiblingDropTarget {
  id: string;
  index: number;
  position: 'before' | 'after';
}

export function resolveDropSiblingWithPosition(
  elements: Element[],
  draggedNode: Pick<ResolvedTreeNode, 'id' | 'parentId' | 'rootCategoryId'>,
  pointerY?: number
): SiblingDropTarget | null {
  const expectedParent = draggedNode.parentId ?? '__ROOT__';
  for (const el of elements) {
    const holder =
      el instanceof HTMLElement
        ? (el.closest('[data-cat-drag-id]') as HTMLElement | null)
        : null;
    if (!holder) continue;
    const id = holder.dataset.catDragId;
    const parentId = holder.dataset.catParentId;
    const rootId = holder.dataset.catRootId;
    const idxRaw = holder.dataset.catIndex;
    if (!id || id === draggedNode.id) continue;
    if (parentId !== expectedParent) continue;
    if (draggedNode.parentId !== null && rootId !== draggedNode.rootCategoryId) continue;
    const index = Number(idxRaw);
    if (!Number.isFinite(index)) continue;

    let position: 'before' | 'after' = 'after';
    if (typeof pointerY === 'number' && typeof holder.getBoundingClientRect === 'function') {
      const rect = holder.getBoundingClientRect();
      const midY = rect.top + rect.height / 2;
      position = pointerY < midY ? 'before' : 'after';
    }
    return { id, index, position };
  }
  return null;
}

/**
 * Pure backward-compatible helper to resolve which sibling drop target sits under a pointer coordinate.
 */
export function resolveDropSiblingAtPoint(
  elements: Element[],
  draggedNode: Pick<ResolvedTreeNode, 'id' | 'parentId' | 'rootCategoryId'>
): { id: string; index: number } | null {
  const resolved = resolveDropSiblingWithPosition(elements, draggedNode);
  if (!resolved) return null;
  return { id: resolved.id, index: resolved.index };
}

/**
 * Compute final insertion index when dragging a sibling from `fromIndex`
 * to before/after `overIndex`.
 */
export function computeReorderTargetIndex(
  fromIndex: number,
  overIndex: number,
  position: 'before' | 'after'
): number {
  if (fromIndex === overIndex) return fromIndex;
  if (fromIndex < overIndex) {
    return position === 'before' ? Math.max(0, overIndex - 1) : overIndex;
  }
  return position === 'after' ? overIndex + 1 : overIndex;
}

/**
 * Unified touch/pen/mouse drag-to-reorder hook for sibling category nodes.
 * Supports touch screens (mobile/tablet) AND desktop drag handles with lifted ghost + drop indicator line.
 */
export function useTouchSiblingDrag(
  onReorder: (node: ResolvedTreeNode, targetIndex: number) => void
) {
  const [activeDrag, setActiveDrag] = useState<ActiveTouchDrag | null>(null);
  const dragRef = useRef<ActiveTouchDrag | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;

  const finishDrag = useCallback((commit: boolean) => {
    const current = dragRef.current;
    dragRef.current = null;
    pointerIdRef.current = null;
    setActiveDrag(null);
    if (
      commit &&
      current &&
      current.overIndex !== null &&
      current.dropPosition !== null
    ) {
      const targetIndex = computeReorderTargetIndex(
        current.node.indexInParent,
        current.overIndex,
        current.dropPosition
      );
      if (targetIndex !== current.node.indexInParent) {
        onReorderRef.current(current.node, targetIndex);
      }
    }
  }, []);

  useEffect(() => {
    if (!activeDrag) return;

    const handlePointerMove = (e: PointerEvent) => {
      if (pointerIdRef.current !== null && e.pointerId !== pointerIdRef.current) return;
      const current = dragRef.current;
      if (!current) return;

      if (e.cancelable) {
        e.preventDefault();
      }

      const elements =
        typeof document.elementsFromPoint === 'function'
          ? document.elementsFromPoint(e.clientX, e.clientY)
          : [];
      const target = resolveDropSiblingWithPosition(elements, current.node, e.clientY);

      const next: ActiveTouchDrag = {
        ...current,
        pointerX: e.clientX,
        pointerY: e.clientY,
        overNodeId: target ? target.id : null,
        overIndex: target ? target.index : null,
        dropPosition: target ? target.position : null,
      };
      dragRef.current = next;
      setActiveDrag(next);
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (pointerIdRef.current !== null && e.pointerId !== pointerIdRef.current) return;
      finishDrag(true);
    };

    const handlePointerCancel = (e: PointerEvent) => {
      if (pointerIdRef.current !== null && e.pointerId !== pointerIdRef.current) return;
      finishDrag(false);
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: false });
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerCancel);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
    };
  }, [Boolean(activeDrag), finishDrag]);

  const getHandlePointerProps = useCallback((node: ResolvedTreeNode) => {
    return {
      onPointerDown: (e: React.PointerEvent) => {
        // Primary button or touch/pen drag
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.stopPropagation();
        if (e.cancelable) {
          e.preventDefault();
        }
        pointerIdRef.current = e.pointerId;
        const initial: ActiveTouchDrag = {
          node,
          pointerX: e.clientX,
          pointerY: e.clientY,
          overNodeId: null,
          overIndex: null,
          dropPosition: null,
        };
        dragRef.current = initial;
        setActiveDrag(initial);
      },
    };
  }, []);

  return {
    activeTouchDrag: activeDrag,
    getHandlePointerProps,
  };
}
