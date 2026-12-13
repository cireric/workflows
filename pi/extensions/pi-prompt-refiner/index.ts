// Pi 1.9+ extension. Only F7 writes to the main editor; never submit.
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { PromptOverlay } from "./overlay.ts";
export { loadTextSource } from "./sources.ts";

const COMMAND = "prompt-refiner";

export async function openPrompt(ctx: ExtensionCommandContext, commands: ReturnType<ExtensionAPI["getCommands"]> = []): Promise<void> {
  const model = ctx.model;
  if (!model) { ctx.ui.notify("请先选择会话模型。", "warning"); return; }
  const modelName = `${model.provider}/${model.id}`;
  await ctx.ui.custom<void>((tui, theme, _keys, done) => new PromptOverlay(ctx, tui, theme, done, COMMAND, modelName, commands),
    { overlay: true, overlayOptions: { width: "94%", margin: 1 } });
}

export default function promptRefiner(pi: ExtensionAPI) {
  pi.registerCommand(COMMAND, {
    description: "把模糊想法整理为结构化提示词（忽略命令参数）",
    handler: async (_ignored, ctx) => {
      if (ctx.mode !== "tui") { if (ctx.hasUI) ctx.ui.notify(`/${COMMAND} 仅支持 Pi TUI。`, "warning"); return; }
      if (!ctx.isIdle()) { ctx.ui.notify(`请等主会话空闲后再打开 /${COMMAND}。`, "warning"); return; }
      await openPrompt(ctx, pi.getCommands());
    },
  });
}
