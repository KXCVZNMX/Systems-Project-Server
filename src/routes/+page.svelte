<script lang="ts">
    import { onMount } from "svelte";
    import { cubicOut } from "svelte/easing";
    import { fade, scale } from "svelte/transition";
    import QueueScannerPanel from "$lib/components/QueueScannerPanel.svelte";

    const IDLE_PROMPT_MS = 30000;
    const IDLE_COUNTDOWN_SECONDS = 12;

    type QueueUser = { email: string; joinedAt: number; name: string | null; image: string | null };
    type QueueResponse = {
        queue: QueueUser[];
        count: number;
        message?: string;
    };

    let queueUsers = $state<QueueUser[]>([]);
    let queueLoaded = $state(false);
    let queueError = $state("");
    let refreshing = $state(false);
    let lastUpdated = $state("");
    let enqueueModalOpen = $state(false);
    let idlePromptOpen = $state(false);
    let idleCountdown = $state(IDLE_COUNTDOWN_SECONDS);

    let idlePromptTimeoutId: number | undefined;
    let idleCountdownIntervalId: number | undefined;

    function formatJoinedAt(joinedAt: number) {
        return new Date(joinedAt).toLocaleTimeString();
    }

    function stampUpdatedTime() {
        lastUpdated = new Date().toLocaleTimeString();
    }

    function parseError(error: unknown, fallback: string) {
        return error instanceof Error ? error.message : fallback;
    }

    function clearIdlePromptTimeout() {
        if (idlePromptTimeoutId !== undefined) {
            window.clearTimeout(idlePromptTimeoutId);
            idlePromptTimeoutId = undefined;
        }
    }

    function clearIdleCountdownInterval() {
        if (idleCountdownIntervalId !== undefined) {
            window.clearInterval(idleCountdownIntervalId);
            idleCountdownIntervalId = undefined;
        }
    }

    function closeEnqueueModal() {
        enqueueModalOpen = false;
        idlePromptOpen = false;
        idleCountdown = IDLE_COUNTDOWN_SECONDS;
        clearIdlePromptTimeout();
        clearIdleCountdownInterval();
    }

    function openEnqueueModal() {
        enqueueModalOpen = true;
        idlePromptOpen = false;
        idleCountdown = IDLE_COUNTDOWN_SECONDS;
        clearIdleCountdownInterval();
        resetEnqueueIdleTimer();
    }

    function startIdleCountdown() {
        clearIdleCountdownInterval();
        idlePromptOpen = true;
        idleCountdown = IDLE_COUNTDOWN_SECONDS;

        idleCountdownIntervalId = window.setInterval(() => {
            idleCountdown -= 1;

            if (idleCountdown <= 0) {
                closeEnqueueModal();
            }
        }, 1000);
    }

    function resetEnqueueIdleTimer() {
        if (!enqueueModalOpen) return;

        idlePromptOpen = false;
        idleCountdown = IDLE_COUNTDOWN_SECONDS;
        clearIdleCountdownInterval();
        clearIdlePromptTimeout();
        idlePromptTimeoutId = window.setTimeout(() => {
            if (enqueueModalOpen) {
                startIdleCountdown();
            }
        }, IDLE_PROMPT_MS);
    }

    function handleBackdropClick(event: MouseEvent) {
        if (event.target === event.currentTarget) {
            closeEnqueueModal();
        }
    }

    function handleQueueUpdatedFromModal(nextQueueUsers: QueueUser[]) {
        queueUsers = nextQueueUsers;
        queueLoaded = true;
        queueError = "";
        stampUpdatedTime();
    }

    function handleBackdropKeydown(event: KeyboardEvent) {
        if (event.key === "Escape") {
            closeEnqueueModal();
        }
    }

    async function loadQueue(options: { silent?: boolean } = {}) {
        if (!options.silent) {
            refreshing = true;
        }

        try {
            const response = await fetch("/api/queue");
            const payload = (await response.json().catch(() => null)) as
                | QueueResponse
                | { message?: string }
                | null;

            if (!response.ok) {
                throw new Error(
                    payload && "message" in payload ? payload.message : "Unable to load queue board."
                );
            }

            queueUsers =
                payload && "queue" in payload && Array.isArray(payload.queue) ? payload.queue : [];
            queueError = "";
            stampUpdatedTime();
        } catch (error) {
            queueError = parseError(error, "Unable to load queue board.");
        } finally {
            queueLoaded = true;
            refreshing = false;
        }
    }

    onMount(() => {
        void loadQueue();

        const intervalId = window.setInterval(() => {
            void loadQueue({ silent: true });
        }, 5000);

        const onVisibilityChange = () => {
            if (document.visibilityState === "visible") {
                void loadQueue({ silent: true });
            }
        };

        document.addEventListener("visibilitychange", onVisibilityChange);

        const onKeyDown = (event: KeyboardEvent) => {
            if (!enqueueModalOpen) return;

            if (event.key === "Escape") {
                closeEnqueueModal();
                return;
            }

            resetEnqueueIdleTimer();
        };

        const onPointerActivity = () => {
            if (!enqueueModalOpen) return;
            resetEnqueueIdleTimer();
        };

        window.addEventListener("keydown", onKeyDown);
        window.addEventListener("pointerdown", onPointerActivity, true);
        window.addEventListener("touchstart", onPointerActivity, true);

        return () => {
            window.clearInterval(intervalId);
            document.removeEventListener("visibilitychange", onVisibilityChange);
            window.removeEventListener("keydown", onKeyDown);
            window.removeEventListener("pointerdown", onPointerActivity, true);
            window.removeEventListener("touchstart", onPointerActivity, true);
            clearIdlePromptTimeout();
            clearIdleCountdownInterval();
        };
    });
</script>

<svelte:head>
    <title>Queue Board</title>
</svelte:head>

<main class="min-h-[calc(100vh-4rem)] bg-base-200 px-2 py-4 sm:px-4 sm:py-6 lg:px-6">
    <section class="mx-auto max-w-7xl space-y-5 lg:space-y-6">
        <div class="touch-panel">
            <div class="flex flex-wrap items-start justify-between gap-4">
                <div class="space-y-2">
                    <p class="badge badge-primary badge-outline">Live Redis Queue</p>
                    <h1 class="text-2xl font-bold tracking-tight sm:text-3xl">Queue Board</h1>
                    <p class="text-sm text-base-content/70 sm:text-base">
                        Watch the queue update in real time. Scan your QR code to join or leave the queue.
                    </p>
                </div>

                <div class="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:gap-2">
                    <button class="btn btn-primary touch-btn w-full sm:w-auto" type="button" onclick={openEnqueueModal}
                        >Scan QR to Join or Leave</button
                    >
                    <button
                        class="btn btn-outline touch-btn w-full sm:w-auto"
                        type="button"
                        onclick={() => loadQueue()}
                        disabled={refreshing}
                    >
                        {refreshing ? "Refreshing..." : "Refresh"}
                    </button>
                </div>
            </div>
        </div>

        <div class="grid gap-3 sm:grid-cols-2">
            <div class="rounded-xl border border-base-300 bg-base-100 p-5">
                <p class="text-xs tracking-wide text-base-content/60 uppercase">People in queue</p>
                <p class="mt-2 text-3xl font-black">{queueUsers.length}</p>
            </div>
            <div class="rounded-xl border border-base-300 bg-base-100 p-5">
                <p class="text-xs tracking-wide text-base-content/60 uppercase">Last updated</p>
                <p class="mt-2 text-3xl font-black">{lastUpdated || "--:--:--"}</p>
            </div>
        </div>

        <div class="touch-panel">
            <div class="mb-4 flex items-center justify-between gap-2">
                <h2 class="text-lg font-semibold sm:text-xl">Current queue</h2>
                {#if refreshing}
                    <span class="loading loading-spinner loading-sm" aria-label="Refreshing queue"></span>
                {/if}
            </div>

            {#if queueError}
                <p class="mb-3 rounded-lg bg-error/10 px-3 py-2 text-sm text-error">{queueError}</p>
            {/if}

            {#if !queueLoaded}
                <p class="text-base-content/70">Loading queue...</p>
            {:else if queueUsers.length === 0}
                <p class="text-base-content/70">
                    Queue is empty. Use <span class="font-medium">Scan QR to Join or Leave</span> to add yourself.
                </p>
            {:else}
                <ol class="space-y-3">
                    {#each queueUsers as user, index (user.email)}
                        <li class="flex items-center justify-between rounded-xl bg-base-200 px-4 py-3">
                            <div class="flex min-w-0 items-center gap-3">
                                {#if user.image}
                                    <img
                                        src={user.image}
                                        alt={user.name ?? user.email}
                                        class="h-11 w-11 rounded-full object-cover"
                                        loading="lazy"
                                    />
                                {:else}
                                    <div
                                        class="flex h-11 w-11 items-center justify-center rounded-full bg-base-300 text-sm font-semibold"
                                    >
                                        {(user.name ?? user.email).slice(0, 1).toUpperCase()}
                                    </div>
                                {/if}

                                <div class="min-w-0">
                                    <p class="truncate text-base font-medium">{user.name ?? "Unknown user"}</p>
                                    <p class="font-mono text-sm break-all text-base-content/70">{user.email}</p>
                                    <p class="text-sm text-base-content/60">Joined {formatJoinedAt(user.joinedAt)}</p>
                                </div>
                            </div>

                            <span class="badge badge-outline badge-lg">#{index + 1}</span>
                        </li>
                    {/each}
                </ol>
            {/if}
        </div>
    </section>
</main>

{#if enqueueModalOpen}
    <div
        class="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 sm:p-6"
        role="dialog"
        aria-modal="true"
        aria-label="Queue scanner modal"
        tabindex="-1"
        onclick={handleBackdropClick}
        onkeydown={handleBackdropKeydown}
        transition:fade={{ duration: 180 }}
    >
        <div
            class="relative h-[95vh] w-full max-w-6xl overflow-auto rounded-2xl border border-base-300 bg-base-100 shadow-2xl"
            transition:scale={{ duration: 180, start: 0.97, opacity: 0.25, easing: cubicOut }}
        >
            <div class="flex items-center justify-between border-b border-base-300 px-4 py-3 sm:px-6">
                <h2 class="text-lg font-semibold sm:text-xl">Scan QR to Join or Leave</h2>
                <button class="btn btn-outline touch-btn" type="button" onclick={closeEnqueueModal}>Close</button>
            </div>

            <QueueScannerPanel onQueueUpdated={handleQueueUpdatedFromModal} />

            {#if idlePromptOpen}
                <div
                    class="absolute inset-0 z-10 flex items-center justify-center bg-black/55 p-4"
                    transition:fade={{ duration: 150 }}
                >
                    <div
                        class="w-full max-w-md rounded-2xl border border-base-300 bg-base-100 p-5 text-center shadow-xl sm:p-6"
                        transition:scale={{ duration: 170, start: 0.95, opacity: 0.35, easing: cubicOut }}
                    >
                        <h3 class="text-xl font-bold">Are you still there?</h3>
                        <p class="mt-2 text-base-content/70">
                            The scanner will close in <span class="font-bold text-warning">{idleCountdown}s</span>
                            if there is no response.
                        </p>
                        <div class="mt-4 flex flex-col gap-3 sm:flex-row sm:justify-center">
                            <button class="btn btn-primary touch-btn" type="button" onclick={resetEnqueueIdleTimer}
                                >Yes, keep scanner open</button
                            >
                            <button class="btn btn-outline touch-btn" type="button" onclick={closeEnqueueModal}
                                >Close now</button
                            >
                        </div>
                    </div>
                </div>
            {/if}
        </div>
    </div>
{/if}
