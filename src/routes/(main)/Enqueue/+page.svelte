<script lang="ts">
    import { onMount } from "svelte";
    import { parseEmail } from "$lib/email";
    import jsQR from "jsqr";

    type Status =
        | "idle"
        | "requesting"
        | "scanning"
        | "recognized"
        | "denied"
        | "unsupported"
        | "error";
    type BarcodeEntry = { format: string; rawValue?: string | null };
    type BarcodeDetectorInstance = {
        detect(source: HTMLVideoElement): Promise<BarcodeEntry[]>;
    };
    type BarcodeDetectorConstructor = new (options: {
        formats: string[];
    }) => BarcodeDetectorInstance;
    type QueueUser = { email: string; joinedAt: number; name: string | null; image: string | null };
    type ScannedUser = { email: string; name: string | null; image: string | null };
    type QueueResponse = {
        queue: QueueUser[];
        count: number;
        message?: string;
        scannedUser?: ScannedUser | null;
    };

    let videoElement = $state<HTMLVideoElement | null>(null);
    let stream = $state<MediaStream | null>(null);
    let status = $state<Status>("idle");
    let errorMessage = $state("");
    let scannedValue = $state("");
    let scannedAt = $state("");
    let scannedFormat = $state("QR code");
    let scannedEmail = $state("");
    let scannedUser = $state<ScannedUser | null>(null);
    let queueUsers = $state<QueueUser[]>([]);
    let queueLoaded = $state(false);
    let queueBusy = $state(false);
    let queueMessage = $state("");
    let queueError = $state("");
    let requestToken = 0;
    let animationFrameId = 0;

    let scannedIsInQueue = $derived(
        scannedEmail ? queueUsers.some((user) => user.email === scannedEmail) : false
    );
    let scannedQueuePosition = $derived(
        scannedEmail ? queueUsers.findIndex((user) => user.email === scannedEmail) + 1 : 0
    );

    function stopCamera() {
        videoElement?.pause();

        if (videoElement) {
            videoElement.srcObject = null;
        }

        stream?.getTracks().forEach((track) => track.stop());
        stream = null;
    }

    function stopScanning() {
        requestToken += 1;

        if (animationFrameId) {
            cancelAnimationFrame(animationFrameId);
            animationFrameId = 0;
        }
    }

    function resetDetection() {
        scannedValue = "";
        scannedAt = "";
        scannedFormat = "QR code";
        scannedEmail = "";
        scannedUser = null;
    }

    function markRecognized(value: string, format = "QR code") {
        const parsedEmail = parseEmail(value);

        scannedValue = value;
        scannedFormat = format;
        scannedAt = new Date().toLocaleString();
        scannedEmail = parsedEmail.ok ? parsedEmail.email : "";
        scannedUser = null;
        queueMessage = "";
        queueError = parsedEmail.ok ? "" : parsedEmail.message;
        status = "recognized";

        if (parsedEmail.ok) {
            void loadQueue({ silent: true, lookupEmail: parsedEmail.email });
        }

        stopScanning();
        stopCamera();
    }

    function getApiErrorMessage(error: unknown, fallback: string) {
        return error instanceof Error ? error.message : fallback;
    }

    async function loadQueue(options: { silent?: boolean; lookupEmail?: string } = {}) {
        try {
            // eslint-disable-next-line svelte/prefer-svelte-reactivity
            const query = new URLSearchParams();
            const lookupEmail = options.lookupEmail ?? scannedEmail;
            if (lookupEmail) {
                query.set("email", lookupEmail);
            }

            const url = query.size ? `/api/queue?${query.toString()}` : "/api/queue";
            const response = await fetch(url);
            const payload = (await response.json().catch(() => null)) as
                | QueueResponse
                | { message?: string }
                | null;

            if (!response.ok) {
                throw new Error(
                    payload && "message" in payload ? payload.message : "Unable to load queue."
                );
            }

            queueUsers =
                payload && "queue" in payload && Array.isArray(payload.queue) ? payload.queue : [];
            scannedUser = payload && "scannedUser" in payload ? (payload.scannedUser ?? null) : null;
            queueLoaded = true;

            if (!options.silent) {
                queueError = "";
            }
        } catch (error) {
            queueLoaded = true;

            if (!options.silent) {
                queueError = getApiErrorMessage(error, "Unable to load queue.");
            }
        }
    }

    async function setQueueMembership(joinQueue: boolean) {
        const parsedEmail = parseEmail(scannedValue);

        if (!parsedEmail.ok) {
            queueError = parsedEmail.message;
            queueMessage = "";
            return;
        }

        queueBusy = true;
        queueError = "";
        queueMessage = "";

        try {
            const response = await fetch("/api/queue", {
                method: joinQueue ? "POST" : "DELETE",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({ email: parsedEmail.email })
            });

            const payload = (await response.json().catch(() => null)) as
                | QueueResponse
                | { message?: string }
                | null;

            if (!response.ok) {
                throw new Error(
                    payload && "message" in payload ? payload.message : "Unable to update queue."
                );
            }

            queueUsers =
                payload && "queue" in payload && Array.isArray(payload.queue)
                    ? payload.queue
                    : queueUsers;
            queueLoaded = true;
            queueMessage = payload && "message" in payload ? (payload.message ?? "") : "";
        } catch (error) {
            queueError = getApiErrorMessage(error, "Unable to update queue.");
        } finally {
            queueBusy = false;
        }
    }

    function formatJoinedAt(joinedAt: number) {
        return new Date(joinedAt).toLocaleTimeString();
    }

    function getCameraErrorMessage(error: unknown) {
        const name = error instanceof DOMException ? error.name : "Error";

        if (name === "NotAllowedError") {
            return {
                status: "denied" as const,
                message: "Camera access was blocked. Please allow it in your browser settings."
            };
        }

        if (name === "NotFoundError") {
            return {
                status: "error" as const,
                message: "No rear camera or video device was found."
            };
        }

        return {
            status: "error" as const,
            message: error instanceof Error ? error.message : "Unable to access the camera."
        };
    }

    function startScanning(localToken: number) {
        if (!videoElement) {
            status = "error";
            errorMessage = "The camera preview could not be prepared.";
            return;
        }

        const canvas = document.createElement("canvas");
        const context = canvas.getContext("2d", { willReadFrequently: true });

        if (!context) {
            status = "error";
            errorMessage = "The QR scanner could not create a processing canvas.";
            return;
        }

        const detector =
            "BarcodeDetector" in window
                ? new (
                      window as Window & { BarcodeDetector: BarcodeDetectorConstructor }
                  ).BarcodeDetector({
                      formats: ["qr_code"]
                  })
                : null;
        let canUseNativeDetector = detector !== null;
        let lastScanTime = 0;

        const scan = async () => {
            if (localToken !== requestToken) {
                return;
            }

            if (
                !stream ||
                !videoElement ||
                videoElement.readyState < HTMLMediaElement.HAVE_CURRENT_DATA
            ) {
                animationFrameId = requestAnimationFrame(scan);
                return;
            }

            const { videoWidth, videoHeight } = videoElement;
            if (!videoWidth || !videoHeight) {
                animationFrameId = requestAnimationFrame(scan);
                return;
            }

            const now = performance.now();
            if (now - lastScanTime < 120) {
                animationFrameId = requestAnimationFrame(scan);
                return;
            }

            lastScanTime = now;

            const maxDimension = 960;
            const scale = Math.min(1, maxDimension / Math.max(videoWidth, videoHeight));
            const width = Math.max(1, Math.round(videoWidth * scale));
            const height = Math.max(1, Math.round(videoHeight * scale));

            if (canvas.width !== width) canvas.width = width;
            if (canvas.height !== height) canvas.height = height;

            context.drawImage(videoElement, 0, 0, width, height);

            if (canUseNativeDetector && detector) {
                try {
                    const barcodes = await detector.detect(videoElement);
                    const qrCode = barcodes.find(
                        (entry: BarcodeEntry) => entry.format === "qr_code" && entry.rawValue
                    );

                    if (qrCode?.rawValue) {
                        markRecognized(qrCode.rawValue, "QR code");
                        return;
                    }
                } catch {
                    canUseNativeDetector = false;
                }
            }

            const imageData = context.getImageData(0, 0, width, height);
            const qrCode = jsQR(imageData.data, width, height, {
                inversionAttempts: "attemptBoth"
            });

            if (qrCode?.data) {
                markRecognized(qrCode.data);
                return;
            }

            animationFrameId = requestAnimationFrame(scan);
        };

        animationFrameId = requestAnimationFrame(scan);
    }

    async function requestCamera() {
        if (!navigator.mediaDevices?.getUserMedia) {
            status = "unsupported";
            errorMessage = "This browser does not support camera access.";
            return;
        }

        stopScanning();
        stopCamera();
        resetDetection();
        status = "requesting";
        errorMessage = "";

        const localToken = requestToken;

        try {
            const localStream = await navigator.mediaDevices.getUserMedia({
                video: {
                    facingMode: { ideal: "environment" },
                    width: { ideal: 1280 },
                    height: { ideal: 720 }
                },
                audio: false
            });

            if (localToken !== requestToken) {
                localStream.getTracks().forEach((track) => track.stop());
                return;
            }

            stream = localStream;

            if (!videoElement) {
                stopCamera();
                status = "error";
                errorMessage = "The camera preview is not ready yet.";
                return;
            }

            videoElement.srcObject = localStream;
            await videoElement.play();

            if (localToken !== requestToken) {
                return;
            }

            status = "scanning";
            startScanning(localToken);
        } catch (error) {
            stopCamera();
            stopScanning();
            const result = getCameraErrorMessage(error);
            status = result.status;
            errorMessage = result.message;
        }
    }

    async function copyResult() {
        if (!scannedValue) return;

        try {
            await navigator.clipboard.writeText(scannedValue);
        } catch {
            // Clipboard access is optional; ignore failures.
        }
    }

    onMount(() => {
        void requestCamera();
        void loadQueue();
        const intervalId = window.setInterval(() => {
            void loadQueue({ silent: true, lookupEmail: scannedEmail || undefined });
        }, 5000);

        return () => {
            window.clearInterval(intervalId);
            stopScanning();
            stopCamera();
        };
    });
</script>

<svelte:head>
    <title>Enqueue</title>
</svelte:head>

<div
    class="mx-auto flex min-h-[70vh] max-w-4xl flex-col gap-6 rounded-2xl border border-base-300 bg-base-100 p-4 shadow-sm sm:p-6"
>
    <div class="space-y-2">
        <h1 class="text-2xl font-semibold sm:text-3xl">QR scanner</h1>
        <p class="max-w-2xl text-base-content/70">
            Point the rear camera at a QR code. The page will scan continuously and show the decoded
            value as soon as it is recognized.
        </p>
    </div>

    <div class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div class="relative overflow-hidden rounded-2xl bg-black shadow-inner">
            <video
                bind:this={videoElement}
                class="aspect-video w-full scale-x-[-1] object-cover"
                autoplay
                muted
                playsinline
            ></video>

            <div class="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div
                    class="h-56 w-56 rounded-3xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.28)] sm:h-72 sm:w-72"
                ></div>
            </div>

            <div
                class="absolute top-3 left-3 rounded-full bg-black/70 px-3 py-1 text-sm text-white backdrop-blur"
            >
                {#if status === "scanning"}
                    Scanning for QR codes
                {:else if status === "recognized"}
                    QR code found
                {:else if status === "requesting"}
                    Starting camera
                {:else}
                    Ready
                {/if}
            </div>
        </div>

        <div class="space-y-4 rounded-2xl border border-base-300 p-4">
            <div class="space-y-2">
                {#if status === "requesting"}
                    <p>Requesting camera permission…</p>
                {:else if status === "scanning"}
                    <p class="font-medium text-success">Camera is active and scanning.</p>
                    <p class="text-sm text-base-content/70">
                        Hold the QR code inside the frame until it is detected.
                    </p>
                {:else if status === "recognized"}
                    <p class="font-medium text-success">QR code recognized.</p>
                    <div class="rounded-xl bg-base-200 p-3">
                        <p class="text-xs tracking-wide text-base-content/60 uppercase">Format</p>
                        <p class="font-medium">{scannedFormat}</p>
                        <p class="mt-3 font-mono text-sm leading-6 break-all">{scannedValue}</p>
                        {#if scannedEmail}
                            <p class="mt-3 text-xs text-success">
                                Scanned email: <span class="font-mono">{scannedEmail}</span>
                            </p>
                            {#if scannedUser}
                                <div class="mt-3 flex items-center gap-3 rounded-lg bg-base-100 p-2">
                                    {#if scannedUser.image}
                                        <img
                                            src={scannedUser.image}
                                            alt={scannedUser.name ?? scannedUser.email}
                                            class="h-10 w-10 rounded-full object-cover"
                                            loading="lazy"
                                        />
                                    {:else}
                                        <div
                                            class="flex h-10 w-10 items-center justify-center rounded-full bg-base-300 text-xs font-semibold"
                                        >
                                            {scannedUser.name?.slice(0, 1).toUpperCase() ?? "?"}
                                        </div>
                                    {/if}
                                    <div>
                                        <p class="text-sm font-medium">
                                            {scannedUser.name ?? "Name unavailable"}
                                        </p>
                                        <p class="text-xs text-base-content/60">
                                            {scannedUser.email}
                                        </p>
                                    </div>
                                </div>
                            {/if}
                        {:else}
                            <p class="mt-3 text-xs text-warning">
                                This QR code is not an email, so it cannot be queued yet.
                            </p>
                        {/if}
                        {#if scannedAt}
                            <p class="mt-3 text-xs text-base-content/60">Scanned at {scannedAt}</p>
                        {/if}
                    </div>
                {:else if status === "denied" || status === "unsupported" || status === "error"}
                    <p class="text-error">{errorMessage}</p>
                {:else}
                    <p>Waiting to request camera access…</p>
                {/if}
            </div>

            <div class="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                <button class="btn btn-primary touch-btn w-full sm:w-auto" type="button" onclick={requestCamera}>
                    {#if status === "recognized"}
                        Scan another QR code
                    {:else}
                        {status === "requesting" ? "Starting camera…" : "Start camera"}
                    {/if}
                </button>

                {#if status === "recognized"}
                    <button class="btn btn-outline touch-btn w-full sm:w-auto" type="button" onclick={copyResult}
                        >Copy value</button
                    >
                    <button
                        class="btn btn-secondary touch-btn w-full sm:w-auto"
                        type="button"
                        onclick={() => setQueueMembership(!scannedIsInQueue)}
                        disabled={!scannedEmail || queueBusy}
                    >
                        {#if queueBusy}
                            Updating queue…
                        {:else if scannedIsInQueue}
                            Leave queue
                        {:else}
                            Join queue
                        {/if}
                    </button>
                {/if}
            </div>

            {#if queueMessage}
                <p class="text-sm text-success">{queueMessage}</p>
            {/if}
            {#if queueError}
                <p class="text-sm text-error">{queueError}</p>
            {/if}
            {#if scannedIsInQueue && scannedQueuePosition > 0}
                <p class="text-sm text-base-content/70">
                    You are currently position #{scannedQueuePosition}.
                </p>
            {/if}

            <p class="text-sm text-base-content/60">
                Camera access typically requires HTTPS, or <code>localhost</code> during development.
                This page prefers the rear camera and falls back to software QR decoding when native detection
                is unavailable.
            </p>
        </div>
    </div>

    <div class="rounded-2xl border border-base-300 p-4 sm:p-6">
        <div class="mb-4 flex items-center justify-between gap-2">
            <h2 class="text-xl font-semibold">Current queue ({queueUsers.length})</h2>
            <button
                class="btn btn-outline touch-btn"
                type="button"
                onclick={() => loadQueue()}
                disabled={queueBusy}
            >
                Refresh
            </button>
        </div>

        {#if !queueLoaded}
            <p class="text-base-content/70">Loading queue…</p>
        {:else if queueUsers.length === 0}
            <p class="text-base-content/70">
                Queue is empty. Scan your email QR code and click Join queue.
            </p>
        {:else}
            <ol class="space-y-2">
                {#each queueUsers as user, index (user.email)}
                    <li class="flex items-center justify-between rounded-xl bg-base-200 px-3 py-2">
                        <div class="flex min-w-0 items-center gap-3">
                            {#if user.image}
                                <img
                                    src={user.image}
                                    alt={user.name ?? user.email}
                                    class="h-9 w-9 rounded-full object-cover"
                                    loading="lazy"
                                />
                            {:else}
                                <div
                                    class="flex h-9 w-9 items-center justify-center rounded-full bg-base-300 text-xs font-semibold"
                                >
                                    {(user.name ?? user.email).slice(0, 1).toUpperCase()}
                                </div>
                            {/if}
                            <div class="min-w-0">
                                <p class="truncate text-sm font-medium">{user.name ?? "Unknown user"}</p>
                                <p class="font-mono text-xs break-all text-base-content/70">{user.email}</p>
                                <p class="text-xs text-base-content/60">
                                    Joined {formatJoinedAt(user.joinedAt)}
                                </p>
                            </div>
                        </div>
                        <span class="badge badge-outline">#{index + 1}</span>
                    </li>
                {/each}
            </ol>
        {/if}
    </div>
</div>
