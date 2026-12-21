export const GUI_CSS = `
.btw-root {
  display: flex;
  flex-direction: column;
  gap: 8px;
  height: min(56vh, 420px);
  min-height: 240px;
  color: var(--fg, CanvasText);
  font-size: 13px;
  line-height: 1.45;
}
.btw-header {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 0 0 auto;
  min-width: 0;
}
.btw-title {
  font-weight: 700;
  font-size: 14px;
}
.btw-muted {
  color: var(--fg-muted, #888);
}
.btw-spacer {
  flex: 1 1 auto;
}
.btw-body {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
}
.btw-transcript {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 4px 4px 8px;
  scrollbar-width: thin;
}
.btw-transcript-inner {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.btw-turn {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.btw-question {
  border-left: 2px solid var(--btw-accent, #6ea8fe);
  padding: 4px 10px;
  border-radius: 0 6px 6px 0;
  background: color-mix(in srgb, currentColor 5%, transparent);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.btw-question-waiting {
  border-left-color: var(--border, rgba(128, 128, 128, 0.4));
  color: var(--fg-muted, #888);
}
.btw-answer {
  padding: 0 8px 0 12px;
  min-width: 0;
}
.btw-answer .btw-markdown {
  font-size: 13px;
}
.btw-gap {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--fg-muted, #888);
  font-size: 11px;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}
.btw-gap::before,
.btw-gap::after {
  content: "";
  flex: 1 1 auto;
  border-top: 1px dashed var(--border, rgba(128, 128, 128, 0.4));
}
.btw-thinking {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--fg-muted, #888);
  padding: 0 8px 0 12px;
}
.btw-failure {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  border-left: 2px solid var(--btw-error, #e5484d);
  padding: 4px 10px;
}
.btw-error {
  color: var(--btw-error, #e5484d);
}
.btw-bold {
  font-weight: 700;
}
.btw-quick {
  position: absolute;
  top: 0;
  left: 50%;
  transform: translateX(-50%);
  z-index: 5;
  min-width: min(340px, 90%);
  max-width: 90%;
  max-height: 100%;
  overflow-y: auto;
  padding: 6px;
  border: 1px solid var(--border, rgba(128, 128, 128, 0.35));
  border-radius: 8px;
  background: var(--bg-surface, Canvas);
  box-shadow: var(--shadow, 0 8px 24px rgba(0, 0, 0, 0.25));
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.btw-quick-row {
  display: flex;
  gap: 8px;
  width: 100%;
  text-align: left;
  padding: 6px 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--fg-muted, #888);
  font: inherit;
  cursor: pointer;
}
.btw-quick-row:hover,
.btw-quick-picked {
  background: color-mix(in srgb, currentColor 8%, transparent);
  color: var(--fg, CanvasText);
}
.btw-quick-number {
  color: var(--btw-accent, #6ea8fe);
  font-variant-numeric: tabular-nums;
}
.btw-composer {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
  border: 1px solid var(--border, rgba(128, 128, 128, 0.35));
  border-left: 2px solid var(--btw-accent, #6ea8fe);
  border-radius: 6px;
  padding: 8px 10px;
  background: var(--bg-deep, transparent);
}
.btw-composer textarea {
  width: 100%;
  min-height: 44px;
  max-height: 120px;
  resize: vertical;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--fg, CanvasText);
  font: inherit;
  line-height: 1.45;
  padding: 0;
  box-sizing: border-box;
}
.btw-composer textarea::placeholder {
  color: var(--fg-muted, #888);
}
.btw-composer-bar {
  display: flex;
  align-items: center;
  gap: 8px;
}
.btw-hint {
  color: var(--fg-muted, #888);
  font-size: 11px;
  flex: 1 1 auto;
}
.btw-footer {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 28px;
  flex-wrap: wrap;
}
.btw-footer-right {
  margin-left: auto;
}
.btw-accent {
  color: var(--btw-accent, #6ea8fe);
}
.btw-reasoning {
  font-variant-numeric: tabular-nums;
}
`
