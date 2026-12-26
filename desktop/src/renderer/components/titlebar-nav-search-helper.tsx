import { ArrowLeft, ArrowRight, Search } from "lucide-react";
import React, { FormEvent, useEffect, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

import { Button } from "./ui/button";
import { Input } from "./ui/input";

type HistoryState = {
  idx: number;
  length: number;
};

function readHistoryState(): HistoryState {
  const state = window.history.state as { idx?: number } | null;
  const idx = typeof state?.idx === "number" ? state.idx : 0;
  const length = window.history.length ?? 0;
  return { idx, length };
}

export function TitlebarNavSearchHelper() {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [historyState, setHistoryState] = useState<HistoryState>(() => readHistoryState());
  const [searchText, setSearchText] = useState(() => searchParams.get("q") ?? "");

  useEffect(() => {
    const handlePopState = () => {
      setHistoryState(readHistoryState());
    };

    window.addEventListener("popstate", handlePopState);
    return () => {
      window.removeEventListener("popstate", handlePopState);
    };
  }, []);

  useEffect(() => {
    setHistoryState(readHistoryState());
    setSearchText(searchParams.get("q") ?? "");
  }, [location.key, searchParams]);

  const canGoBack = historyState.idx > 0;
  const canGoForward = historyState.idx < historyState.length - 1;

  const handleSearchSubmit = (event: FormEvent) => {
    event.preventDefault();
    const query = searchText.trim();
    const search = query ? `?q=${encodeURIComponent(query)}` : "";
    navigate({ pathname: "/search", search });
  };

  const handleBack = () => {
    if (canGoBack) {
      navigate(-1);
    }
  };

  const handleForward = () => {
    if (canGoForward) {
      navigate(1);
    }
  };

  const isOnSearchPage = location.pathname === "/search";

  return (
    <div className="flex min-w-0 pl-6">
      <div className="clickable flex min-w-0 items-center gap-1">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-9 w-9 text-muted-foreground"
          onClick={handleBack}
          disabled={!canGoBack}
          aria-label="Go back"
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-9 w-9 text-muted-foreground"
          onClick={handleForward}
          disabled={!canGoForward}
          aria-label="Go forward"
        >
          <ArrowRight className="h-4 w-4" />
        </Button>

        {!isOnSearchPage && (
          <form onSubmit={handleSearchSubmit}>
            <div className="relative ml-2 w-[340px]">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
              <Input
                type="text"
                placeholder="Search anime"
                aria-label="Search anime"
                value={searchText}
                onChange={(event) => setSearchText(event.target.value)}
                className="h-9 pl-10 text-sm"
              />
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
