import React, {
  useMemo,
  useState,
  useEffect,
  useRef,
  useCallback,
  useDeferredValue,
  startTransition,
} from "react";
import { useSearchParams, useLocation } from "react-router-dom";
import { useDebounce } from "../../hooks/useDataHooks";
import { PageHeader } from "../common/PageHeader";
import { ASRSearchInput } from "./ASRSearchInput";
import { ASRDataTable, type ASRDataTableRef } from "../list/ASRDataTable";
import { ErrorBoundary } from "./ErrorBoundary";
import {
  normalizeForSearch,
  pruneOrphanedDividers,
} from "../../lib/asr-utils";

interface ListColumnDef<T> {
  key: keyof T | string;
  label: React.ReactNode;
  type?: string;
  isRank?: boolean;
  color?: string;
  width?: string;
  getValue?: (item: T) => React.ReactNode;
  onHeaderClick?: () => void;
  isActiveSort?: boolean;
  headerTitle?: string;
  headerControl?: React.ReactNode;
}

interface SearchableListItem {
  isDivider?: boolean;
  searchKey?: string;
}

interface AnimatedListViewProps<T extends object = Record<string, unknown>> {
  title: string;
  theme: "light" | "dark";
  data: T[];
  searchPlaceholder?: string;
  searchSubtext?:
    | React.ReactNode
    | ((props: {
        searchedData: T[];
        search: string;
        clearSearch: () => void;
      }) => React.ReactNode);
  headerControls?: React.ReactNode;
  topControls?: React.ReactNode;
  isLoading: boolean;
  onItemClick?: (item: T) => void;
  middleLabel?: string;
  columns?: ListColumnDef<T>[];
  viewType?: "card" | "table" | "hairline" | "list";
  hideSubtitle?: boolean;
  hideTitle?: boolean;
  categoryName?: "Players" | "Teams" | "Courses";
  showVideoColumn?: boolean;
  tableRef?: React.RefObject<ASRDataTableRef | null>;
  highlightedKey?: string | null;
  footer?: React.ReactNode;
  children?:
    | React.ReactNode
    | ((props: { searchedData: T[] }) => React.ReactNode);
}

function AnimatedListViewInner<T extends object = Record<string, unknown>>({
  title,
  theme,
  data,
  searchPlaceholder,
  searchSubtext,
  headerControls,
  topControls,
  isLoading,
  onItemClick,
  middleLabel,
  columns,
  viewType = "hairline",
  hideSubtitle = false,
  hideTitle = false,
  showVideoColumn = false,
  tableRef,
  highlightedKey = null,
  footer,
  children,
}: AnimatedListViewProps<T>) {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const locationStateRef = useRef(location.state);
  locationStateRef.current = location.state;
  const legacySearchKey = `q_${title}`;
  const isSearchEnabled = Boolean(searchPlaceholder);
  const urlSearch = isSearchEnabled
    ? searchParams.get("q") || searchParams.get(legacySearchKey) || ""
    : "";

  const [searchInput, setSearchInput] = useState(urlSearch);
  const lastCommittedSearchRef = useRef(urlSearch);

  useEffect(() => {
    if (!isSearchEnabled) {
      setSearchInput((prev) => (prev === "" ? prev : ""));
      lastCommittedSearchRef.current = "";
      return;
    }
    if (urlSearch !== lastCommittedSearchRef.current) {
      lastCommittedSearchRef.current = urlSearch;
      setSearchInput(urlSearch);
    }
  }, [urlSearch, isSearchEnabled]);

  const commitSearchToUrl = useCallback(
    (val: string) => {
      if (!isSearchEnabled) return;
      if (val === lastCommittedSearchRef.current && !searchParams.has(legacySearchKey)) {
        return;
      }
      lastCommittedSearchRef.current = val;
      startTransition(() => {
        setSearchParams(
          (prev) => {
            const next = new URLSearchParams(prev);
            next.delete(legacySearchKey);
            if (val) {
              next.set("q", val);
            } else {
              next.delete("q");
            }
            return next;
          },
          {
            replace: true,
            preventScrollReset: true,
            state: locationStateRef.current,
          },
        );
      });
    },
    [isSearchEnabled, legacySearchKey, searchParams, setSearchParams],
  );

  const debouncedUrlCommit = useDebounce(searchInput, 180);
  useEffect(() => {
    if (!isSearchEnabled) return;
    commitSearchToUrl(debouncedUrlCommit);
  }, [debouncedUrlCommit, isSearchEnabled, commitSearchToUrl]);

  const search = isSearchEnabled ? searchInput : "";
  const setSearch = useCallback(
    (val: string) => {
      setSearchInput(val);
      if (val === "") {
        commitSearchToUrl("");
      }
    },
    [commitSearchToUrl],
  );

  const deferredSearch = useDeferredValue(search);
  const effectiveFilterQuery = search ? deferredSearch : "";

  const searchedData = useMemo(() => {
    const term = normalizeForSearch(String(effectiveFilterQuery || ""));
    if (!term) return data;
    const searchTerms = term.split(/[\s,]+/).filter(Boolean);
    const filtered = data.filter((item) => {
      const searchable = item as SearchableListItem;
      if (searchable?.isDivider) return true;
      const key = searchable?.searchKey || "";
      return searchTerms.every((t: string) => key.includes(t));
    });
    return pruneOrphanedDividers(
      filtered as (T & SearchableListItem)[],
    ) as T[];
  }, [effectiveFilterQuery, data]);

  const resolvedViewType: "table" | "card" | "hairline" =
    viewType === "table"
      ? "table"
      : viewType === "card"
        ? "card"
        : "hairline";

  return (
    <div className="flex flex-col flex-1 w-full max-w-5xl mx-auto">
      <PageHeader title={hideTitle ? undefined : title} theme={theme}>
        <div className="flex flex-col gap-2 w-full">
          {(topControls || headerControls) && (
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2 w-full">
              {topControls && (
                <div className="flex justify-center md:justify-start shrink-0">
                  {topControls}
                </div>
              )}
              {headerControls && (
                <div className="flex items-center justify-between md:justify-end w-full md:w-auto shrink-0">
                  {headerControls}
                </div>
              )}
            </div>
          )}
          {searchSubtext && (
            <div>
              {typeof searchSubtext === "function"
                ? searchSubtext({
                    searchedData,
                    search,
                    clearSearch: () => setSearch(""),
                  })
                : searchSubtext}
            </div>
          )}
          {searchPlaceholder && (
            <ASRSearchInput
              value={search}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                setSearch(e.target.value)
              }
              placeholder={searchPlaceholder}
              ariaLabel={searchPlaceholder}
              theme={theme}
              className="w-full"
            />
          )}
        </div>
      </PageHeader>

      {children ? (
        typeof children === "function" ? children({ searchedData }) : children
      ) : (
        <ErrorBoundary fallbackMessage="Failed to render the data list.">
          <ASRDataTable
            ref={tableRef}
            data={searchedData as unknown as Record<string, unknown>[]}
            isLoading={isLoading}
            viewType={resolvedViewType}
            onItemClick={
              onItemClick as ((item: Record<string, unknown>) => void) | undefined
            }
            middleLabel={middleLabel}
            columns={
              (columns || []) as unknown as Array<{
                key: string;
                label: React.ReactNode;
                type?: string;
                isRank?: boolean;
                color?: string;
                width?: string;
                getValue?: (item: Record<string, unknown>) => React.ReactNode;
                onHeaderClick?: () => void;
                isActiveSort?: boolean;
                headerTitle?: string;
                headerControl?: React.ReactNode;
              }>
            }
            hideSubtitle={hideSubtitle}
            showVideoColumn={showVideoColumn}
            highlightedKey={highlightedKey}
          />
        </ErrorBoundary>
      )}

      {footer && <div className="px-3 sm:px-6 pt-4 pb-2">{footer}</div>}
    </div>
  );
}

export const AnimatedListView = React.memo(
  AnimatedListViewInner,
) as typeof AnimatedListViewInner;
