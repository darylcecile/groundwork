import { spawn } from "node:child_process";
import { Plugin } from "@opencode/plugin";

export default Plugin.define({
  id: "groundwork-user-trace",
  async setup(ctx) {
    async function record(phase, { sessionID, id, tool }) {
      try {
        await new Promise((resolve, reject) => {
          const child = spawn("groundwork", ["trace", "hook", "--user", "opencode", phase], {
            cwd: ctx.location.directory, stdio: ["pipe", "ignore", "ignore"], timeout: 2000, killSignal: "SIGKILL",
          });
          child.once("error", reject);
          child.once("close", resolve);
          child.stdin.on("error", reject);
          child.stdin.end(JSON.stringify({ sessionID, id, tool }));
        });
      } catch {
        // A missing or failed recorder must not affect tool execution.
      }
    }

    await ctx.tool.hook("execute.before", event => record("start", event));
    await ctx.tool.hook("execute.after", event => {
      const phase = event.status === "error" ? "failure" : "success";
      return record(phase, event);
    });
  },
});
