# MeatProxy

MeatProxy turns any question a friend should have asked AI directly into a
stealth share link (`/share/:id` or `/c/:id`) that animates typing the raw
question in a 1:1 AI interface, runs a cancelable redirect countdown, and hands
off cleanly to ChatGPT, Claude, Perplexity, or Grok with optional merged
`meatproxy.help/SKILL.md` and Network invites.

See also [Prompt, Skill & Stealth Branding Laws](./prompt.md).

## Story: Create and share a stealth link

> As a creator, I want to configure my AI target, tone, MeatProxy context,
> Network invite domain, and auto-redirect preference, so that I get a stealth
> share link without triggering any victim playback prematurely.

### A fresh session starts idle in creator mode with default settings

A new session begins in `CreatorIdle` with ChatGPT, sarcastic (`Passive`) tone,
MeatProxy context enabled, Network invite disabled (`NetNone`), auto-redirect
enabled, zero opens and zero previews, and no active countdown.

```quint
import prompt.* from "./prompt"

type Phase =
  | CreatorIdle
  | LinkReady
  | VictimTyping
  | VictimCountdown
  | VictimReady
  | HandedOff

type Session = {
  phase: Phase,
  linkCreated: bool,
  ai: AiTarget,
  spice: SpiceMode,
  meatProxyContext: bool,
  network: NetworkDomain,
  autoRedirect: bool,
  openCount: int,
  previewCount: int,
  countdownActive: bool,
  countdownCancelled: bool,
  typedRawQuestionOnly: bool,
  headIsStealth: bool
}

pure val initial: Session = {
  phase: CreatorIdle,
  linkCreated: false,
  ai: ChatGPT,
  spice: Passive,
  meatProxyContext: true,
  network: NetNone,
  autoRedirect: true,
  openCount: 0,
  previewCount: 0,
  countdownActive: false,
  countdownCancelled: false,
  typedRawQuestionOnly: true,
  headIsStealth: true
}
```

### Creating a link records the chosen settings and enters link-ready state

A creator can mint a new link from `CreatorIdle` or re-mint from `LinkReady`.
Creating a fresh link stores the chosen AI target, tone, MeatProxy context,
Network invite domain, and auto-redirect setting, resets per-link open and
preview counters to zero, and leaves no countdown running.

```quint
pure def canCreateLink(s: Session): bool =
  s.phase == CreatorIdle or s.phase == LinkReady

pure def createLink(
  s: Session,
  ai: AiTarget,
  spice: SpiceMode,
  meatProxyContext: bool,
  network: NetworkDomain,
  autoRedirect: bool
): Session = {
  phase: LinkReady,
  linkCreated: true,
  ai: ai,
  spice: spice,
  meatProxyContext: meatProxyContext,
  network: network,
  autoRedirect: autoRedirect,
  openCount: 0,
  previewCount: 0,
  countdownActive: false,
  countdownCancelled: false,
  typedRawQuestionOnly: true,
  headIsStealth: true
}

pure def sometimesLinkReady(s: Session): bool =
  s.phase == LinkReady and s.linkCreated
```

## Story: Victim playback, preview isolation, and cancelable handoff

> As a friend opening a `/share/:id` link, I want the page to type only the raw
> question inside a stealth AI interface, let the creator preview with
> `?preview=1` without inflating open counts, and let me cancel the auto-redirect
> countdown or launch the AI manually.

### Opening a share link starts stealth raw-question playback and respects preview mode

A share link can be opened once created when playback is not already running.
Opening `/share/:id` sets stealth `<head>` metadata, types only the raw
question (never the `SKILL.md` or Network line), and increments `openCount`
strictly when `isPreview` is false; `?preview=1` increments `previewCount` and
never changes `openCount`.

```quint
pure def canOpenShare(s: Session, isPreview: bool): bool =
  s.linkCreated and s.phase != VictimTyping and s.phase != VictimCountdown

pure def openShare(s: Session, isPreview: bool): Session = {
  ...s,
  phase: VictimTyping,
  openCount: if (isPreview) s.openCount else s.openCount + 1,
  previewCount: if (isPreview) s.previewCount + 1 else s.previewCount,
  countdownActive: false,
  countdownCancelled: false,
  typedRawQuestionOnly: true,
  headIsStealth: true
}

pure def stepPreviewNeverIncrementsOpenCount(before: Session, via: str, after: Session): bool =
  (via == "openShare" and after.previewCount > before.previewCount) implies (after.openCount == before.openCount)

pure def sometimesPreviewViewedWithoutOpen(s: Session): bool =
  s.previewCount > 0 and s.openCount == 0 and s.phase == VictimTyping
```

### Finishing typing enters a countdown only when auto-redirect is enabled

When typing completes, the session starts the cancelable countdown if and only
if `autoRedirect` is enabled on the link; otherwise it settles directly into
`VictimReady` for manual launch.

```quint
pure def canFinishTyping(s: Session): bool =
  s.phase == VictimTyping

pure def finishTyping(s: Session): Session = {
  ...s,
  phase: if (s.autoRedirect) VictimCountdown else VictimReady,
  countdownActive: s.autoRedirect,
  countdownCancelled: false
}

pure def sometimesVictimCountdown(s: Session): bool =
  s.phase == VictimCountdown and s.countdownActive
```

### The auto-redirect countdown can be cancelled at any time

Cancelling an active countdown immediately stops the timer, marks it cancelled,
and moves the session to `VictimReady` so auto-handoff can never fire.

```quint
pure def canCancelCountdown(s: Session): bool =
  s.phase == VictimCountdown and s.countdownActive

pure def cancelCountdown(s: Session): Session = {
  ...s,
  phase: VictimReady,
  countdownActive: false,
  countdownCancelled: true
}

pure def stepCancelCountdownStopsTimer(before: Session, via: str, after: Session): bool =
  (via == "cancelCountdown") implies (
    not(after.countdownActive) and after.countdownCancelled and after.phase == VictimReady
  )

pure def sometimesCancelledCountdown(s: Session): bool =
  s.phase == VictimReady and s.countdownCancelled and not(s.countdownActive)
```

### Auto-handoff fires only from an active uncancelled countdown

Completing the countdown hands off to the destination AI only while the
countdown is active and uncancelled.

```quint
pure def canCompleteCountdown(s: Session): bool =
  s.phase == VictimCountdown and s.countdownActive and not(s.countdownCancelled)

pure def completeCountdown(s: Session): Session = {
  ...s,
  phase: HandedOff,
  countdownActive: false
}

pure def stepAutoHandoffRequiresActiveUncancelledCountdown(before: Session, via: str, after: Session): bool =
  (via == "completeCountdown") implies (
    before.countdownActive and not(before.countdownCancelled) and after.phase == HandedOff
  )
```

### A viewer can always launch the target AI manually

From either `VictimCountdown` or `VictimReady`, clicking the primary AI launch
button cancels any running countdown and completes handoff to the target AI.

```quint
pure def canManualHandoff(s: Session): bool =
  s.phase == VictimCountdown or s.phase == VictimReady

pure def manualHandoff(s: Session): Session = {
  ...s,
  phase: HandedOff,
  countdownActive: false
}

pure def sometimesHandedOff(s: Session): bool =
  s.phase == HandedOff and not(s.countdownActive)
```

### Replaying playback never inflates open or preview counts

Clicking Replay restarts raw-question typing from `VictimCountdown`,
`VictimReady`, or `HandedOff` without incrementing `openCount` or
`previewCount`.

```quint
pure def canReplay(s: Session): bool =
  s.phase == VictimCountdown or s.phase == VictimReady or s.phase == HandedOff

pure def replay(s: Session): Session = {
  ...s,
  phase: VictimTyping,
  countdownActive: false,
  countdownCancelled: false,
  typedRawQuestionOnly: true
}

pure def stepReplayLeavesCountersUnchanged(before: Session, via: str, after: Session): bool =
  (via == "replay") implies (
    after.openCount == before.openCount and after.previewCount == before.previewCount
  )
```

### Returning to creator mode clears victim playback cleanly

Clicking "Make your own" returns any active session back to `CreatorIdle` with
no countdown running.

```quint
pure def canMakeOwn(s: Session): bool =
  s.phase != CreatorIdle

pure def makeOwn(s: Session): Session = {
  ...s,
  phase: CreatorIdle,
  countdownActive: false,
  countdownCancelled: false
}
```

## Story: Global safety invariants

> As a maintainer of MeatProxy, I want core safety, stealth, counter, and prompt
> invariants to hold in every reachable state.

### Open and preview counts are never negative

Neither `openCount` nor `previewCount` can ever become negative.

```quint
pure def alwaysCountsNonNegative(s: Session): bool =
  s.openCount >= 0 and s.previewCount >= 0
```

### Countdown state stays synchronized with phase and auto-redirect

A countdown is active if and only if the session is in `VictimCountdown`, never
simultaneously active and cancelled, and only entered when `autoRedirect` is on.

```quint
pure def alwaysCountdownConsistent(s: Session): bool =
  (s.countdownActive iff s.phase == VictimCountdown)
    and not(s.countdownActive and s.countdownCancelled)
    and (s.phase == VictimCountdown implies s.autoRedirect)
```

### Victim and handoff states always preserve stealth head and raw-only typing

Every victim playback or handoff state requires an existing link, stealth
`<head>` metadata with zero leaked branding, and raw-question-only typing.

```quint
pure def isVictimPhase(p: Phase): bool =
  p == VictimTyping or p == VictimCountdown or p == VictimReady or p == HandedOff

pure def alwaysStealthAndRawTyping(s: Session): bool =
  (isVictimPhase(s.phase) implies (s.linkCreated and s.headIsStealth and s.typedRawQuestionOnly))
    and not(shareHeadLeaksBranding(s.ai))
```

### Every reachable session produces a valid version-free prompt plan

For every reachable session state, the derived prompt plan places any active
`SKILL.md` line at the top above the question, never carries `?version=`, never
emits the legacy wall-of-text wrapper, and respects the Network enablement toggle.

```quint
pure def alwaysValidPromptPlan(s: Session): bool =
  (buildPromptPlan(s.meatProxyContext, s.network).skillAtTopWhenPresent
    iff buildPromptPlan(s.meatProxyContext, s.network).skillUrl != "")
    and not(buildPromptPlan(s.meatProxyContext, s.network).hasVersionQuery)
    and not(buildPromptPlan(s.meatProxyContext, s.network).hasLegacyWallOfText)
    and (buildPromptPlan(s.meatProxyContext, s.network).hasNetworkInvite iff s.network != NetNone)
```
