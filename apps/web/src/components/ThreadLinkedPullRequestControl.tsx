import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";

import { useOpenPrLink } from "~/lib/openPullRequestLink";
import { useRightPanelStore } from "~/rightPanelStore";
import { useQuietThreadShell } from "~/state/entities";

import { ComposerControl } from "./chat/ComposerControl";
import {
  ThreadLinkedIssueBadgeControl,
  ThreadPullRequestBadgeControl,
  useThreadDisplayedPullRequest,
} from "./ThreadStatusIndicators";

// linked PRs and issues wherever the branch selector that normally shows them is hidden
export function ThreadLinkedPullRequestControl({
  environmentId,
  threadId,
}: {
  environmentId: EnvironmentId;
  threadId: ThreadId;
}) {
  const threadRef = scopeThreadRef(environmentId, threadId);
  const thread = useQuietThreadShell(threadRef);
  const { badge, number, url, status } = useThreadDisplayedPullRequest(environmentId, thread);
  const openPrLink = useOpenPrLink(threadRef);
  const linkedIssues = thread?.issues ?? [];
  const openList = () => useRightPanelStore.getState().open(threadRef, "pull-requests");

  return (
    <>
      <ThreadPullRequestBadgeControl
        render={<ComposerControl size="xs" />}
        badge={badge}
        environmentId={environmentId}
        projectId={thread?.projectId ?? null}
        pullRequests={thread?.pullRequests ?? []}
        number={number}
        url={url}
        status={status}
        onOpenList={openList}
        onOpenPullRequest={(event, targetUrl = url) => {
          if (targetUrl) openPrLink(event, targetUrl);
        }}
      />
      {linkedIssues.length > 0 ? (
        <ThreadLinkedIssueBadgeControl
          render={<ComposerControl size="xs" className="min-w-0 max-w-28 shrink" />}
          environmentId={environmentId}
          threadRef={threadRef}
          issues={linkedIssues}
          onOpenList={openList}
        />
      ) : null}
    </>
  );
}
