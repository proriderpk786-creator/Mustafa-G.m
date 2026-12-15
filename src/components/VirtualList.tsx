import React, { useEffect, useMemo, useRef, useState } from 'react';

export interface ProgressiveWindowResult<T> {
  visibleItems: T[];
  hasMore: boolean;
  remainingCount: number;
  sentinelRef: React.RefObject<HTMLDivElement | null>;
  loadMore: () => void;
  showAll: () => void;
}

/**
 * Progressively windows large lists using IntersectionObserver so the DOM never
 * mounts hundreds of heavy cards at once while preserving variable card heights.
 */
export function useProgressiveWindow<T>(
  items: readonly T[],
  initialCount = 16,
  stepCount = 16
): ProgressiveWindowResult<T> {
  const [limit, setLimit] = useState<number>(initialCount);
  const prevLenRef = useRef<number>(items.length);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (items.length <= initialCount || items.length < prevLenRef.current / 2) {
      setLimit(initialCount);
    }
    prevLenRef.current = items.length;
  }, [items.length, initialCount]);

  const hasMore = limit < items.length;
  const remainingCount = Math.max(0, items.length - limit);

  useEffect(() => {
    if (!hasMore) return;
    const node = sentinelRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setLimit((prev) => Math.min(items.length, prev + stepCount));
        }
      },
      { rootMargin: '520px 0px' }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, items.length, stepCount]);

  const visibleItems = useMemo(
    () => (limit >= items.length ? (items as T[]) : items.slice(0, limit)),
    [items, limit]
  );

  const loadMore = () => setLimit((prev) => Math.min(items.length, prev + stepCount));
  const showAll = () => setLimit(items.length);

  return {
    visibleItems,
    hasMore,
    remainingCount,
    sentinelRef,
    loadMore,
    showAll,
  };
}

interface VirtualWindowListProps<T> {
  items: readonly T[];
  initialCount?: number;
  stepCount?: number;
  className?: string;
  itemClassName?: string;
  getKey: (item: T, index: number) => React.Key;
  renderItem: (item: T, index: number) => React.ReactNode;
  loadMoreLabel?: string;
}

export function VirtualWindowList<T>({
  items,
  initialCount = 16,
  stepCount = 16,
  className = '',
  itemClassName = 'pr-virtual-item',
  getKey,
  renderItem,
  loadMoreLabel,
}: VirtualWindowListProps<T>) {
  const { visibleItems, hasMore, remainingCount, sentinelRef, loadMore } = useProgressiveWindow(
    items,
    initialCount,
    stepCount
  );

  return (
    <>
      <div className={className}>
        {visibleItems.map((item, idx) => (
          <div key={getKey(item, idx)} className={itemClassName}>
            {renderItem(item, idx)}
          </div>
        ))}
      </div>
      {hasMore && (
        <div ref={sentinelRef} className="py-3 flex justify-center">
          <button
            type="button"
            onClick={loadMore}
            className="pr-no-3d px-4 py-1.5 rounded-xl border border-ds-border bg-ds-surface-alt text-xs font-bold text-ds-text-muted hover:text-ds-text"
          >
            {loadMoreLabel || `Load more (${remainingCount})`}
          </button>
        </div>
      )}
    </>
  );
}

interface TableWindowRowsProps<T> {
  items: readonly T[];
  colSpan: number;
  initialCount?: number;
  stepCount?: number;
  renderRow: (item: T, index: number) => React.ReactNode;
  loadMoreLabel?: string;
}

export function TableWindowRows<T>({
  items,
  colSpan,
  initialCount = 20,
  stepCount = 20,
  renderRow,
  loadMoreLabel,
}: TableWindowRowsProps<T>) {
  const { visibleItems, hasMore, remainingCount, sentinelRef, loadMore } = useProgressiveWindow(
    items,
    initialCount,
    stepCount
  );

  return (
    <>
      {visibleItems.map((item, idx) => renderRow(item, idx))}
      {hasMore && (
        <tr>
          <td colSpan={colSpan} className="px-4 py-3 text-center">
            <div ref={sentinelRef} className="inline-flex justify-center">
              <button
                type="button"
                onClick={loadMore}
                className="pr-no-3d px-4 py-1.5 rounded-xl border border-zinc-200 bg-zinc-50 text-xs font-bold text-zinc-600 hover:text-zinc-900"
              >
                {loadMoreLabel || `Load more (${remainingCount})`}
              </button>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
