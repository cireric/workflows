import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth, wrapTextWithAnsi, type Editor } from "@earendil-works/pi-tui";
import type { View } from "./views.ts";
import { plain } from "./workflow.ts";

export class Viewport {
  offset = 0;
  tooSmall = false;
  #maxOffset = 0;
  #pageSize = 1;
  #wrapped?: { width: number; body: string; lines: string[] };
  #theme: Theme;
  #prefix: string;

  constructor(theme: Theme, command: string) {
    this.#theme = theme;
    this.#prefix = `/${command} · `;
  }

  invalidate() { this.#wrapped = undefined; }

  scroll(pages: number, lines: number) {
    const delta = pages * this.#pageSize || lines;
    this.offset = Math.max(0, Math.min(this.#maxOffset, this.offset + delta));
  }

  #wrap(body: string, width: number) {
    if (this.#wrapped?.width !== width || this.#wrapped.body !== body) {
      const lines = plain(body).replace(/\t/g, "    ").split("\n").flatMap(line => wrapTextWithAnsi(line, width));
      this.#wrapped = { width, body, lines };
    }
    return this.#wrapped.lines;
  }

  render(width: number, terminalRows: number, view: View, editor?: Editor, note = "", confirming = false): string[] {
    const rows = terminalRows - 2; // Overlay margin above and below.
    this.tooSmall = width < 20 || rows < 11;
    if (this.tooSmall) return [truncateToWidth("请放大终端", width)];
    const theme = this.#theme;
    const pad = width >= 60 ? "  " : "";
    const inner = width - pad.length * 2;
    const row = (line: string) => {
      const fitted = truncateToWidth(line, inner);
      return `${pad}${fitted}${" ".repeat(Math.max(0, inner - visibleWidth(fitted)))}${pad}`;
    };
    const lines = this.#wrap(view.body, inner);
    const editLines = editor && !confirming ? editor.render(inner) : [];
    const border = rows >= 16 ? [theme.fg("accent", "─".repeat(width))] : [];
    const notices = note && !confirming ? [row(theme.fg("warning", note))] : [];
    const available = rows - 1 - 2 * border.length - notices.length - editLines.length;
    let hints = wrapTextWithAnsi(view.hint, inner);
    if (!confirming && hints.length > Math.min(2, available - 1)) {
      const compact = `${view.hint.split(" · ")[0]} · F1 帮助`;
      hints = [visibleWidth(compact) <= inner ? compact : "F1 快捷键"];
    }
    this.#pageSize = Math.max(1, available - hints.length);
    const total = lines.length;
    this.#maxOffset = Math.max(0, total - this.#pageSize);
    this.offset = Math.min(this.#maxOffset, this.offset);
    const end = this.offset + this.#pageSize;
    const header = (this.#maxOffset ? `[${this.offset + 1}–${end}/${total}] ` : "") + view.title;
    const title = visibleWidth(this.#prefix + header) <= inner ? this.#prefix + header : header;
    return [...border, row(theme.fg("accent", plain(title))),
      ...lines.slice(this.offset, end).map(row), ...editLines.map(row),
      ...hints.map(line => row(theme.fg("dim", line))), ...notices, ...border];
  }
}
