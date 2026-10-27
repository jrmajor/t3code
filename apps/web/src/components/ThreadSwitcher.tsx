import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { replaceComposerContextReferences } from "@t3tools/shared/composerContextReferences";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { SquarePenIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { composerDraftHasUserContent, DraftId, useComposerDraftStore } from "../composerDraftStore";
import { useThreadRouteTarget } from "../hooks/useThreadRouteTarget";
import { useStableCallback } from "../hooks/useStableCallback";
import { cn } from "../lib/utils";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { useProjects, useThreadShell } from "../state/entities";
import { environmentThreadShells } from "../state/threads";
import { buildThreadRouteParams } from "../threadRoutes";
import { useUiStateStore } from "../uiStateStore";
import { ProjectFavicon } from "./ProjectFavicon";
import { resolveThreadLastVisitedAt, resolveThreadStatusPill } from "./Sidebar.logic";
import {
  initialThreadSwitcherIndex,
  recordThreadSwitcherVisit,
  resolveThreadSwitcherEntries,
  stepThreadSwitcherIndex,
  threadSwitcherKeyForRoute,
  type ThreadSwitcherEntry,
} from "./ThreadSwitcher.logic";

const HISTORY_STORAGE_KEY = "t3code:fork:thread-switcher-history";
// A quick Ctrl+Tab tap toggles threads without flashing the list.
const REVEAL_DELAY_MS = 150;

function readHistory(): readonly string[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(HISTORY_STORAGE_KEY) ?? "[]");
    return Array.isArray(parsed)
      ? parsed.filter((entry): entry is string => typeof entry === "string")
      : [];
  } catch {
    return [];
  }
}

let history: readonly string[] | null = null;

function recordVisit(key: string) {
  const previous = history ?? readHistory();
  history = recordThreadSwitcherVisit(previous, key);
  if (history === previous) return;
  try {
    window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history));
  } catch {}
}

interface SwitcherSession {
  readonly entries: readonly ThreadSwitcherEntry[];
  readonly selectedIndex: number;
  readonly visible: boolean;
}

export function ThreadSwitcher() {
  const navigate = useNavigate();
  const routeTarget = useThreadRouteTarget();
  const routeDraftEnvironmentId = useComposerDraftStore((store) =>
    routeTarget?.kind === "draft"
      ? store.getDraftSession(routeTarget.draftId)?.environmentId
      : null,
  );
  const routeDraftThreadId = useComposerDraftStore((store) =>
    routeTarget?.kind === "draft" ? store.getDraftSession(routeTarget.draftId)?.threadId : null,
  );
  const routeKey = threadSwitcherKeyForRoute(
    routeTarget,
    routeDraftEnvironmentId && routeDraftThreadId
      ? scopeThreadRef(routeDraftEnvironmentId, routeDraftThreadId)
      : null,
  );
  const [session, setSession] = useState<SwitcherSession | null>(null);
  const sessionRef = useRef<SwitcherSession | null>(null);
  const revealTimerRef = useRef<number | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- records committed route visits into the external recency list; render may run without committing
  useEffect(() => {
    if (routeKey !== null) recordVisit(routeKey);
  }, [routeKey]);

  const update = (next: SwitcherSession | null) => {
    sessionRef.current = next;
    setSession(next);
  };
  const clearRevealTimer = () => {
    if (revealTimerRef.current === null) return;
    window.clearTimeout(revealTimerRef.current);
    revealTimerRef.current = null;
  };
  const close = useStableCallback(() => {
    clearRevealTimer();
    if (sessionRef.current !== null) update(null);
  });
  const openEntry = useStableCallback((entry: ThreadSwitcherEntry | undefined) => {
    close();
    if (entry === undefined) return;
    if (entry.kind === "thread") {
      void navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(scopeThreadRef(entry.thread.environmentId, entry.thread.id)),
      });
    } else {
      void navigate({ to: "/draft/$draftId", params: { draftId: DraftId.make(entry.draftId) } });
    }
  });
  const start = useStableCallback((reverse: boolean) => {
    const threadByKey = new Map(
      appAtomRegistry
        .get(environmentThreadShells.threadShellsAtom)
        .map((thread) => [
          scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
          thread,
        ]),
    );
    const drafts = useComposerDraftStore.getState();
    const entries = resolveThreadSwitcherEntries({
      history: history ?? readHistory(),
      threadByKey,
      draftSessionById: drafts.draftThreadsByThreadKey,
      draftHasContent: (draftId) => composerDraftHasUserContent(drafts.draftsByThreadKey[draftId]),
      currentKey: routeKey,
    });
    const selectedIndex = initialThreadSwitcherIndex({ entries, currentKey: routeKey, reverse });
    if (selectedIndex === null) return;
    update({ entries, selectedIndex, visible: false });
    revealTimerRef.current = window.setTimeout(() => {
      revealTimerRef.current = null;
      const current = sessionRef.current;
      if (current !== null) update({ ...current, visible: true });
    }, REVEAL_DELAY_MS);
  });
  const move = (current: SwitcherSession, delta: 1 | -1) => {
    clearRevealTimer();
    update({
      ...current,
      visible: true,
      selectedIndex: stepThreadSwitcherIndex(current.selectedIndex, current.entries.length, delta),
    });
  };

  const onKeyDown = useStableCallback((event: KeyboardEvent) => {
    const current = sessionRef.current;
    if (event.key === "Tab" && event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      event.stopPropagation();
      if (current === null) start(event.shiftKey);
      else move(current, event.shiftKey ? -1 : 1);
      // HTML previews replay the press but never Ctrl's release, so switch at once.
      const replayed = sessionRef.current;
      if (!event.isTrusted && replayed !== null)
        openEntry(replayed.entries[replayed.selectedIndex]);
      return;
    }
    if (current === null) return;
    if (!["Escape", "Enter", "ArrowDown", "ArrowUp"].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") close();
    else if (event.key === "Enter") openEntry(current.entries[current.selectedIndex]);
    else move(current, event.key === "ArrowDown" ? 1 : -1);
  });
  const onKeyUp = useStableCallback((event: KeyboardEvent) => {
    const current = sessionRef.current;
    if (event.key !== "Control" || current === null) return;
    openEntry(current.entries[current.selectedIndex]);
  });

  // Layout effects run before the sidebar's effect adds its own Ctrl+Tab listener, so this one claims the key first.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window key and blur listeners have no handler to live in
  useLayoutEffect(() => {
    // Capture phase so the composer and terminal never see Ctrl+Tab or the
    // keys that drive an open switcher.
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    // Ctrl's release lands in another app once the window loses focus.
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", close);
      close();
    };
  }, [close, onKeyDown, onKeyUp]);

  if (session === null || !session.visible) return null;
  return (
    <ThreadSwitcherList
      entries={session.entries}
      selectedIndex={session.selectedIndex}
      onOpen={openEntry}
    />
  );
}

function ThreadSwitcherList(props: {
  readonly entries: readonly ThreadSwitcherEntry[];
  readonly selectedIndex: number;
  readonly onOpen: (entry: ThreadSwitcherEntry) => void;
}) {
  const gt = useGT();
  const projects = useProjects();
  const projectByKey = new Map(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project] as const),
  );
  return (
    <div
      role="listbox"
      aria-label={gt`Recent threads`}
      className="dialog-glass fixed top-[15vh] left-1/2 z-50 flex w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 flex-col gap-0.5 rounded-2xl border p-1.5"
    >
      {props.entries.map((entry, index) => (
        <ThreadSwitcherRow
          key={entry.key}
          entry={entry}
          projectByKey={projectByKey}
          selected={index === props.selectedIndex}
          onOpen={props.onOpen}
        />
      ))}
    </div>
  );
}

function ThreadSwitcherRow(props: {
  readonly entry: ThreadSwitcherEntry;
  readonly projectByKey: ReadonlyMap<string, EnvironmentProject>;
  readonly selected: boolean;
  readonly onOpen: (entry: ThreadSwitcherEntry) => void;
}) {
  const { entry } = props;
  // The entry is a snapshot from when the switcher opened; status and title
  // follow the live shell.
  const thread =
    useThreadShell(
      entry.kind === "thread" ? scopeThreadRef(entry.thread.environmentId, entry.thread.id) : null,
    ) ?? (entry.kind === "thread" ? entry.thread : null);
  const localLastVisitedAt = useUiStateStore((state) =>
    entry.kind === "thread" ? state.threadLastVisitedAtById[entry.key] : undefined,
  );
  const draftSession = useComposerDraftStore((store) =>
    entry.kind === "draft" ? store.draftThreadsByThreadKey[entry.draftId] : undefined,
  );
  const draftPrompt = useComposerDraftStore((store) =>
    entry.kind === "draft" ? store.draftsByThreadKey[entry.draftId]?.prompt : undefined,
  );
  const owner = thread ?? draftSession;
  const project = owner
    ? props.projectByKey.get(`${owner.environmentId}:${owner.projectId}`)
    : null;
  const status = thread
    ? resolveThreadStatusPill({
        thread: {
          ...thread,
          lastVisitedAt: resolveThreadLastVisitedAt(thread.lastVisitedAt, localLastVisitedAt),
        },
      })
    : null;
  const title = thread
    ? thread.title
    : replaceComposerContextReferences(draftPrompt ?? "", (occurrence) => occurrence.label)
        .trim()
        .split("\n", 1)[0] || "New thread";

  return (
    <div
      role="option"
      aria-selected={props.selected}
      className={cn(
        "flex h-8 cursor-default items-center gap-2 rounded-lg px-2 text-sm select-none",
        props.selected ? "bg-accent text-accent-foreground" : "text-foreground/90",
      )}
      // Ctrl is held, so on macOS this press is a secondary click that never
      // produces a click event.
      onMouseDown={(event) => {
        event.preventDefault();
        props.onOpen(entry);
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <span className="flex size-3.5 shrink-0 items-center justify-center">
        {entry.kind === "draft" ? (
          <SquarePenIcon aria-hidden className="size-3.5 text-muted-foreground" />
        ) : status ? (
          <span
            role="img"
            aria-label={status.label}
            className={cn(
              "size-2 rounded-full",
              status.dotClass,
              status.pulse && "motion-safe:animate-status-pulse",
            )}
          />
        ) : null}
      </span>
      <span className="min-w-0 flex-1 truncate font-medium">{title}</span>
      {project ? (
        <span className="flex max-w-[40%] min-w-0 shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
          <ProjectFavicon project={project} className="size-3.5 shrink-0" />
          <span className="truncate">{project.title}</span>
        </span>
      ) : null}
    </div>
  );
}
