import { spawn } from "child_process";
import { config } from "dotenv";

// Load .env variables into process.env on module load
config({ override: false });

/**
 * Announce a short message via TTS on the server host (e.g. Raspberry Pi).
 *
 * Behavior:
 * - Disabled by default. Enable by setting environment variable TTS_ANNOUNCE=true (or 1).
 * - You may override the TTS command and default args with TTS_COMMAND and TTS_ARGS.
 *   Example: TTS_COMMAND=say TTS_ARGS='-v Samantha'
 * - Defaults to using `espeak` with args `-ven+f3 -s140 --`.
 *
 * The function is resilient: it never throws if the command is missing; it resolves when the child process
 * exits or after a short timeout.
 */
export async function announce(message: string): Promise<void> {
    try {
        const enabledEnv = (process.env.TTS_ANNOUNCE || "").toLowerCase();
        const enabled = enabledEnv === "1" || enabledEnv === "true" || enabledEnv === "on";

        console.log(`[TTS] TTS_ANNOUNCE=${process.env.TTS_ANNOUNCE}, enabled=${enabled}`);

        if (!enabled) {
            console.log(`[TTS] Announcements disabled`);
            return;
        }

        const cmd = process.env.TTS_COMMAND || "espeak";
        // If custom args are provided use them, else default to espeak-friendly args
        const defaultArgs = ["-ven+f3", "-s140", "--"];
        const argsStr = process.env.TTS_ARGS || "";

        // Parse args: handle quoted strings and space-separated args
        const args: string[] = [];
        if (argsStr) {
            // Simple: split by space but this works for most cases
            args.push(...argsStr.split(" ").filter(a => a.length > 0));
        } else {
            args.push(...defaultArgs);
        }

        // append the message as the last argument
        args.push(message);

        console.log(`[TTS] Spawning: ${cmd} ${args.join(" ")}`);

        const child = spawn(cmd, args, {
            stdio: ["pipe", "inherit", "inherit"],
            shell: false
        });

        // Resolve when process exits or after 7s to avoid hanging forever
        await new Promise<void>((resolve) => {
            let resolved = false;
            const done = () => {
                if (resolved) return;
                resolved = true;
                resolve();
            };

            child.on("error", (err) => {
                console.error(`[TTS] Spawn error: ${err.message}`);
                done();
            });

            child.on("close", (code) => {
                console.log(`[TTS] Process closed with code ${code}`);
                done();
            });

            setTimeout(() => {
                console.log(`[TTS] Timeout reached, resolving`);
                done();
            }, 7000);
        });
    } catch (error) {
        // Swallow errors - TTS must not break queue behaviour
        console.error(`[TTS] Caught error: ${error instanceof Error ? error.message : String(error)}`);
        return;
    }
}


