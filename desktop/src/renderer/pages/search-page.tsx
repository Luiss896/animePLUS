import { Search } from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { EmptyState } from "@/renderer/components/koma/empty-state";
import { PAGE_CLASS } from "@/renderer/components/page-header";
import { COVER_ASPECT_CLASS, SHOW_GRID_CLASS, ShowGrid } from "@/renderer/components/show-grid";
import { Button } from "@/renderer/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/renderer/components/ui/select";
import { Skeleton } from "@/renderer/components/ui/skeleton";
import { useDebouncedValue } from "@/renderer/hooks/use-debounced-value";
import { useWelcomeSearch } from "@/renderer/hooks/use-welcome-search";
import {
  SEARCH_FILTER_ANY_VALUE,
  defaultSearchFilterValues,
  type SearchFilterDefinition,
  type SearchFilterValues,
} from "@/shared/search-filters";
import { cn } from "@/renderer/lib/utils";
import type { ShowSearchResult } from "@/shared/types";

const SEARCH_DEBOUNCE_MS = 500;

function displayTitle(show: ShowSearchResult): string {
  return show.title.english ?? show.title.romanji ?? show.title.native ?? show.providerId;
}

/** "16 sub, 14 dub", leaving out a version the source does not have. */
function availabilityLabel(show: ShowSearchResult): string | undefined {
  const subCount = show.availableEpisodes?.sub ?? 0;
  const dubCount = show.availableEpisodes?.dub ?? 0;
  const parts = [
    subCount > 0 ? `${subCount} sub` : null,
    dubCount > 0 ? `${dubCount} dub` : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : undefined;
}

const GRID_SKELETON_COUNT = 18;

function SearchGridSkeleton() {
  return (
    <div className={SHOW_GRID_CLASS} aria-busy="true" aria-label="Loading search results">
      {Array.from({ length: GRID_SKELETON_COUNT }, (_, i) => (
        <Skeleton key={i} className={cn("w-full", COVER_ASPECT_CLASS)} />
      ))}
    </div>
  );
}

function filterTriggerLabel(def: SearchFilterDefinition, value: string | undefined): string {
  const selected = value ?? def.defaultValue ?? SEARCH_FILTER_ANY_VALUE;
  if (!def.required && selected === SEARCH_FILTER_ANY_VALUE) {
    return def.allLabel;
  }
  return def.options.find((o) => o.value === selected)?.label ?? def.allLabel;
}

export function SearchPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const qFromUrl = searchParams.get("q") ?? "";

  const [query, setQuery] = useState(qFromUrl);
  const debouncedQuery = useDebouncedValue(query, SEARCH_DEBOUNCE_MS);

  useEffect(() => {
    setQuery(qFromUrl);
  }, [qFromUrl]);

  const [filterDefs, setFilterDefs] = useState<SearchFilterDefinition[]>([]);
  const [filters, setFilters] = useState<SearchFilterValues>({});
  const [filtersReady, setFiltersReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void window.streamProvider
      .getSearchFilters()
      .then((defs) => {
        if (cancelled) return;
        setFilterDefs(defs);
        setFilters(defaultSearchFilterValues(defs));
      })
      .catch(() => {
        if (cancelled) return;
        setFilterDefs([]);
        setFilters({});
      })
      .finally(() => {
        if (!cancelled) setFiltersReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const { results, loading, error } = useWelcomeSearch(debouncedQuery, {
    // Wait for provider filter defs so the first search isn't unfiltered then filtered.
    loadLatestWhenEmpty: filtersReady,
    filters: filtersReady ? filters : undefined,
  });

  const setFilterValue = useCallback((key: string, value: string) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
  }, []);

  const openShow = useCallback(
    (show: ShowSearchResult) => {
      navigate(`/show/${show.id}?providerId=${encodeURIComponent(show.providerId)}`, {
        state: { anime: show },
      });
    },
    [navigate]
  );

  const clearAll = useCallback(() => {
    setQuery("");
    setFilters(defaultSearchFilterValues(filterDefs));
  }, [filterDefs]);

  /*
   * Sort goes to the right, apart from the filters: it orders the results, the
   * others decide which ones there are.
   */
  const orderedFilterDefs = [...filterDefs].sort(
    (a, b) => Number(a.key === "sort") - Number(b.key === "sort")
  );
  const isFiltered =
    query !== "" ||
    filterDefs.some(
      (def) =>
        (filters[def.key] ?? def.defaultValue ?? SEARCH_FILTER_ANY_VALUE) !==
        (def.defaultValue ?? SEARCH_FILTER_ANY_VALUE)
    );

  return (
    <div className={cn(PAGE_CLASS, "gap-[26px]")}>
      <label className="flex h-[76px] items-center gap-[18px] border-b-2 border-foreground">
        <Search className="h-7 w-7 shrink-0" strokeWidth={1.7} aria-hidden="true" />
        <input
          type="text"
          placeholder="Search anime"
          aria-label="Search anime"
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="min-w-0 flex-1 bg-transparent font-display text-4xl leading-tight outline-none placeholder:text-muted-foreground"
        />
      </label>

      {filterDefs.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-[34px]">
          {orderedFilterDefs.map((def) => {
            const value = filters[def.key] ?? def.defaultValue ?? SEARCH_FILTER_ANY_VALUE;
            return (
              <Select key={def.key} value={value} onValueChange={(v) => setFilterValue(def.key, v)}>
                <SelectTrigger className={def.key === "sort" ? "ml-auto" : undefined}>
                  <SelectValue placeholder={def.allLabel}>
                    {filterTriggerLabel(def, value)}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {!def.required && (
                    <SelectItem value={SEARCH_FILTER_ANY_VALUE}>{def.allLabel}</SelectItem>
                  )}
                  {def.options
                    .filter((opt) => def.required || opt.value !== SEARCH_FILTER_ANY_VALUE)
                    .map((opt) => (
                      <SelectItem key={`${def.key}:${opt.value}`} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            );
          })}
          {isFiltered ? (
            <Button
              type="button"
              variant="link"
              className="px-0 font-medium"
              aria-label="Clear all filters"
              onClick={clearAll}
            >
              Clear
            </Button>
          ) : null}
        </div>
      )}

      {error && (
        <p className="text-destructive" role="alert">
          {error}
        </p>
      )}

      {loading && !error && <SearchGridSkeleton />}

      {!loading && !error && results.length > 0 && (
        <ShowGrid
          items={results.map((show) => ({
            id: `${show.id}-${show.providerId}`,
            rating: show.score,
            coverUrl: show.thumbnail,
            title: displayTitle(show),
            subtitle: availabilityLabel(show),
            onClick: () => openShow(show),
          }))}
        />
      )}

      {!loading && !error && results.length === 0 && <EmptyState>No results found.</EmptyState>}
    </div>
  );
}
