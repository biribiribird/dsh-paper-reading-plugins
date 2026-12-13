window.__ModuleLoader__.load({
  id: '@local/dsh-paper-reader',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { memo, useCallback, useEffect, useMemo, useRef, useState } = React

    // The Host renders chat Markdown and math with this shell primitive. The
    // reader reuses it when available so **bold**, `code`, and $LaTeX$ in a
    // translated sentence render instead of showing raw markup.
    let MarkdownText
    try {
      MarkdownText = require('@deepseek-ai/dsh-client-ui-primitives')?.MarkdownText
    } catch {
      MarkdownText = undefined
    }
    const MARKDOWN_LABELS = {
      code: {
        copyLabel: 'Copy',
        copiedLabel: 'Copied',
        toolbarLabels: { codeLabel: 'Code', wrapLabel: 'Wrap', unwrapLabel: 'Unwrap' },
      },
      footnotes: 'Footnotes',
    }

    const NS = 'paperReader'
    const API = '/paper-reader/api'
    const PENDING_ZH = '⟪待译⟫'
    let activeSessionId = null
    let overlayOpen = false
    const overlayListeners = new Set()
    function setOverlayOpen(next) {
      if (overlayOpen === next) return
      overlayOpen = next
      for (const listener of overlayListeners) listener()
    }
    function useOverlayOpen() {
      const [, force] = useState(0)
      useEffect(() => {
        const listener = () => force((value) => value + 1)
        overlayListeners.add(listener)
        return () => overlayListeners.delete(listener)
      }, [])
      return overlayOpen
    }

    const CSS = `
.dpr-page {
  /* A warm editorial canvas in the spirit of the reference article pages. The
     custom aliases are scoped to this panel; the rest of DSH keeps its theme. */
  --dpr-paper-bg: #F6F2EA;
  --dpr-paper-card: #FBF8F2;
  --dpr-paper-sunken: #EEE8DD;
  --dpr-paper-overlay: #FFFDF9;
  --dpr-ink: #1D1B17;
  --dpr-muted: #6D665C;
  --dpr-line: rgba(29, 27, 23, 0.16);
  --dpr-line-strong: rgba(29, 27, 23, 0.28);
  --dpr-accent: #A94F32;
  --dpr-accent-soft: #E7D5C8;
  --dpr-error: #A5472E;
  --dpr-serif: Georgia, 'Iowan Old Style', 'Times New Roman', 'Songti SC', 'Noto Serif SC', serif;
  --dpr-sans: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Noto Sans SC', sans-serif);
  --dpr-gutter: clamp(24px, 4vw, 56px);
  --dsw-alias-bg-base: var(--dpr-paper-bg);
  --dsw-alias-bg-layer-1: var(--dpr-paper-card);
  --dsw-alias-bg-layer-2: var(--dpr-paper-sunken);
  --dsw-alias-bg-overlay: var(--dpr-paper-overlay);
  --dsw-alias-border-l1: var(--dpr-line);
  --dsw-alias-border-l2: var(--dpr-line-strong);
  --dsw-alias-label-primary: var(--dpr-ink);
  --dsw-alias-label-secondary: var(--dpr-muted);
  --dsw-alias-brand-primary: var(--dpr-accent);
  --dsw-alias-state-error-primary: var(--dpr-error);
  color-scheme: light;
  height: 100%;
  flex: 1 1 auto;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  container-type: inline-size;
  padding: calc(18px + var(--dsh-frame-top-clearance, 0px)) 0 88px;
  color: var(--dsw-alias-label-primary);
  background:
    radial-gradient(1100px 590px at 86% -9%, color-mix(in srgb, var(--dpr-accent) 10%, transparent), transparent 70%),
    radial-gradient(900px 520px at -8% 26%, color-mix(in srgb, var(--dpr-accent-soft) 28%, transparent), transparent 72%),
    var(--dpr-paper-bg);
  font-family: var(--dpr-sans);
  font-size: 15px;
  line-height: 1.6;
  scroll-behavior: smooth;
}
body[data-ds-dark-theme] .dpr-page {
  --dpr-paper-bg: #191612;
  --dpr-paper-card: #221E18;
  --dpr-paper-sunken: #2A251D;
  --dpr-paper-overlay: #2A241C;
  --dpr-ink: #F3EDE2;
  --dpr-muted: #B0A698;
  --dpr-line: rgba(243, 237, 226, 0.16);
  --dpr-line-strong: rgba(243, 237, 226, 0.28);
  --dpr-accent: #E19A74;
  --dpr-accent-soft: #4A3125;
  --dpr-error: #E89C82;
  color-scheme: dark;
}
@media (prefers-reduced-motion: reduce) {
  .dpr-page { scroll-behavior: auto; }
}
.dpr-page *,
.dpr-page *::before,
.dpr-page *::after { box-sizing: border-box; }
.dpr-page h1, .dpr-page h2, .dpr-page h3, .dpr-page p, .dpr-page figure, .dpr-page pre { margin: 0; }
.dpr-page [data-dpr-focus]:focus { outline: none; }
.dpr-page button { font: inherit; color: inherit; }
.dpr-page button, .dpr-page [role='button'] { -webkit-tap-highlight-color: transparent; }
.dpr-page a { color: inherit; }
.dpr-page img { display: block; max-width: 100%; }
.dpr-page ::selection {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 30%, transparent);
  color: var(--dsw-alias-label-primary);
}
.dpr-overlayRoot {
  position: fixed;
  inset: 0;
  z-index: 90;
  overflow: hidden;
  pointer-events: auto;
  isolation: isolate;
  background: #F6F2EA;
  color: var(--dsw-alias-label-primary);
}
body[data-ds-dark-theme] .dpr-overlayRoot { background: #191612; }
.dpr-pageOverlay {
  height: 100dvh;
  padding-top: calc(16px + env(safe-area-inset-top, 0px));
}
.dpr-closeButton {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex: none;
  height: 30px;
  padding: 0 9px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 70%, transparent);
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
}
@media (hover: hover) {
  .dpr-closeButton:hover {
    border-color: var(--dsw-alias-border-l2);
    background: var(--dsw-alias-bg-layer-2);
    color: var(--dsw-alias-label-primary);
  }
}
.dpr-closeButton:focus-visible { outline: 2px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 62%, transparent); outline-offset: 2px; }
.dpr-mastheadLeading { display: flex; align-items: center; gap: 12px; min-width: 0; }
.dpr-processingExit { display: flex; justify-content: flex-start; margin-bottom: 10px; }
.dpr-shell {
  width: 100%;
  max-width: 1320px;
  margin: 0 auto;
  padding: 0 clamp(20px, 4vw, 56px);
}
.dpr-masthead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 4px 0 24px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
}
.dpr-wordmark {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.015em;
}
.dpr-wordmark svg { color: var(--dsw-alias-brand-primary); flex: none; }
.dpr-mastActions {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.dpr-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 26px;
  padding: 0 9px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 999px;
  color: var(--dsw-alias-label-secondary);
  font-size: 10px;
  font-weight: 650;
  letter-spacing: 0.09em;
  text-transform: uppercase;
  white-space: nowrap;
}
.dpr-chipDot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--dsw-alias-brand-primary);
}
.dpr-iconButton {
  width: 34px;
  height: 34px;
  display: inline-grid;
  place-items: center;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 9px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
}
@media (hover: hover) {
  .dpr-iconButton:hover:not(:disabled) {
    background: var(--dsw-alias-bg-layer-2);
    border-color: var(--dsw-alias-border-l2);
    color: var(--dsw-alias-label-primary);
  }
}
.dpr-iconButton:focus-visible,
.dpr-button:focus-visible,
.dpr-back:focus-visible,
.dpr-card:focus-visible,
.dpr-feature:focus-visible,
.dpr-pair:focus-visible,
.dpr-tocLink:focus-visible,
.dpr-textButton:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 70%, transparent);
  outline-offset: 3px;
}
.dpr-iconButton:disabled { opacity: 0.5; cursor: default; }
.dpr-spin { animation: dpr-spin 0.9s linear infinite; }
@keyframes dpr-spin { to { transform: rotate(360deg); } }
.dpr-button {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 34px;
  padding: 0 13px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 9px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font-size: 13px;
  cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
}
@media (hover: hover) {
  .dpr-button:hover:not(:disabled) {
    background: var(--dsw-alias-bg-layer-2);
    border-color: var(--dsw-alias-border-l2);
    color: var(--dsw-alias-label-primary);
  }
}
.dpr-button:disabled { opacity: 0.55; cursor: default; }
.dpr-textButton {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 2px;
  border: 0;
  background: none;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  cursor: pointer;
}
@media (hover: hover) { .dpr-textButton:hover { color: var(--dsw-alias-label-primary); } }
.dpr-indexHero {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: end;
  gap: 40px;
  padding: clamp(48px, 7vw, 84px) 0 clamp(36px, 5vw, 56px);
  border-bottom: 1px solid var(--dsw-alias-border-l1);
}
.dpr-indexHeroMain { min-width: 0; }
.dpr-eyebrow {
  display: flex;
  align-items: center;
  gap: 9px;
  margin-bottom: 22px;
  color: var(--dsw-alias-brand-primary);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.15em;
  text-transform: uppercase;
}
.dpr-eyebrow::before {
  content: '';
  width: 18px;
  height: 1px;
  background: currentColor;
  opacity: 0.65;
}
.dpr-display {
  max-width: 840px;
  color: var(--dsw-alias-label-primary);
  font-family: var(--dpr-serif);
  font-size: clamp(42px, 6.1vw, 78px);
  font-weight: 500;
  letter-spacing: -0.04em;
  line-height: 0.98;
  text-wrap: balance;
}
.dpr-deck {
  max-width: 620px;
  margin-top: 24px;
  color: var(--dsw-alias-label-secondary);
  font-size: 16px;
  line-height: 1.7;
  text-wrap: pretty;
}
.dpr-statBox {
  display: flex;
  align-items: stretch;
  gap: 26px;
  padding-left: 28px;
  border-left: 1px solid var(--dsw-alias-border-l1);
  white-space: nowrap;
}
.dpr-stat { display: flex; flex-direction: column; gap: 3px; }
.dpr-statValue {
  color: var(--dsw-alias-label-primary);
  font-family: var(--dpr-serif);
  font-size: 32px;
  font-variant-numeric: tabular-nums;
  font-weight: 500;
  line-height: 1.1;
}
.dpr-statLabel {
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  letter-spacing: 0.02em;
}
.dpr-upload {
  display: flex;
  align-items: center;
  gap: 15px;
  margin-top: 26px;
  padding: 14px 16px;
  border: 1px dashed var(--dsw-alias-border-l2);
  border-radius: 12px;
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 58%, transparent);
  transition: border-color 140ms ease, background-color 140ms ease;
}
.dpr-upload.isDragging {
  border-color: var(--dsw-alias-brand-primary);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, var(--dsw-alias-bg-base));
}
.dpr-uploadLead {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  flex: none;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-brand-primary);
}
.dpr-uploadBody { flex: 1; min-width: 0; }
.dpr-uploadTitle {
  font-family: var(--dpr-serif);
  font-size: 19px;
  font-weight: 500;
  letter-spacing: -0.02em;
  line-height: 1.3;
}
.dpr-uploadText {
  margin-top: 3px;
  color: var(--dsw-alias-label-secondary);
  font-size: 11.5px;
  line-height: 1.55;
}
.dpr-uploadPath {
  margin-top: 8px;
  padding: 5px 7px;
  overflow-wrap: anywhere;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-secondary);
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 10px;
  line-height: 1.5;
}
.dpr-uploadPrompt {
  display: inline-block;
  margin-top: 7px;
  padding: 4px 7px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 10.5px;
  user-select: all;
}
.dpr-uploadHint {
  margin-top: 7px;
  color: var(--dsw-alias-label-secondary);
  font-size: 10.5px;
}
.dpr-uploadActions { flex: none; display: flex; align-items: center; gap: 8px; }
.dpr-fileInput {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
  border: 0;
  opacity: 0;
}
.dpr-button[data-disabled='true'] { opacity: 0.55; cursor: default; }
.dpr-dropOverlay {
  position: fixed;
  inset: 0;
  z-index: 90;
  display: grid;
  place-items: center;
  padding: 24px;
  background: color-mix(in srgb, var(--dpr-paper-bg) 70%, transparent);
  backdrop-filter: blur(4px);
  pointer-events: none;
}
.dpr-dropOverlayCard {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  padding: 26px 36px;
  border: 2px dashed color-mix(in srgb, var(--dpr-accent) 72%, transparent);
  border-radius: 18px;
  background: var(--dpr-paper-card);
  box-shadow: 0 18px 50px color-mix(in srgb, var(--dpr-ink) 16%, transparent);
  color: var(--dpr-ink);
  font-family: var(--dpr-serif);
  font-size: 19px;
  line-height: 1.3;
  text-align: center;
}
.dpr-dropOverlayCard .dpr-dropOverlayIcon { color: var(--dpr-accent); }
.dpr-dropOverlayCard span {
  color: var(--dpr-muted);
  font-family: var(--dpr-sans);
  font-size: 12px;
  line-height: 1.5;
}
.dpr-sectionBar {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 20px;
  padding: 30px 0 18px;
}
.dpr-sectionTitle {
  font-family: var(--dpr-serif);
  font-size: 24px;
  font-weight: 500;
  letter-spacing: -0.02em;
}
.dpr-count {
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.dpr-errorBanner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin: 0 0 18px;
  padding: 11px 14px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 34%, var(--dsw-alias-border-l1));
  border-radius: 10px;
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 7%, transparent);
  color: var(--dsw-alias-label-secondary);
  font-size: 12.5px;
}
.dpr-feature {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(250px, 0.65fr);
  min-height: 320px;
  overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 18px;
  background: var(--dsw-alias-bg-layer-1);
  cursor: pointer;
  text-align: left;
  transition: transform 160ms ease, border-color 160ms ease, box-shadow 160ms ease;
}
@media (hover: hover) {
  .dpr-feature:hover {
    transform: translateY(-2px);
    border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 32%, var(--dsw-alias-border-l1));
    box-shadow: 0 14px 40px color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent);
  }
}
.dpr-featureBody {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  padding: clamp(26px, 3.5vw, 44px);
}
.dpr-featureArt {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 28px;
  padding: 30px clamp(24px, 3vw, 40px);
  border-left: 1px solid var(--dsw-alias-border-l1);
  background:
    linear-gradient(160deg, color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, transparent), transparent 70%),
    var(--dsw-alias-bg-layer-2);
}
.dpr-cardEyebrow {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  color: var(--dsw-alias-label-secondary);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}
.dpr-cardEyebrow .dpr-brandText { color: var(--dsw-alias-brand-primary); }
.dpr-sampleTag {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 7px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 999px;
  color: var(--dsw-alias-label-secondary);
  font-size: 9px;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.dpr-featureTitle {
  max-width: 660px;
  margin-top: 18px;
  color: var(--dsw-alias-label-primary);
  font-family: var(--dpr-serif);
  font-size: clamp(28px, 3.4vw, 44px);
  font-weight: 500;
  letter-spacing: -0.032em;
  line-height: 1.06;
  text-wrap: balance;
}
.dpr-zhTitle {
  margin-top: 8px;
  color: var(--dsw-alias-label-secondary);
  font-family: var(--dpr-serif);
  font-size: 16px;
  line-height: 1.5;
}
.dpr-preview {
  display: -webkit-box;
  max-width: 660px;
  margin-top: 18px;
  overflow: hidden;
  color: var(--dsw-alias-label-secondary);
  font-size: 13.5px;
  line-height: 1.72;
  text-wrap: pretty;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}
.dpr-cardMeta {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  margin-top: 24px;
  color: var(--dsw-alias-label-secondary);
  font-size: 10.5px;
  letter-spacing: 0.055em;
  text-transform: uppercase;
}
.dpr-cardMeta span { white-space: nowrap; }
.dpr-cardCta {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-top: auto;
  padding-top: 24px;
  color: var(--dsw-alias-brand-primary);
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.02em;
}
.dpr-cardCta svg { transition: transform 160ms ease; }
@media (hover: hover) { .dpr-feature:hover .dpr-cardCta svg, .dpr-card:hover .dpr-cardCta svg { transform: translateX(3px); } }
.dpr-motif {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 11px;
  width: 100%;
  max-width: 260px;
}
.dpr-motifHead {
  display: flex;
  justify-content: space-between;
  margin-bottom: 2px;
  color: var(--dsw-alias-label-secondary);
  font-size: 9px;
  font-weight: 650;
  letter-spacing: 0.13em;
  text-transform: uppercase;
}
.dpr-motifRow {
  display: flex;
  align-items: center;
  gap: 9px;
  opacity: 0.55;
}
.dpr-motifRow.isActive { opacity: 1; }
.dpr-motifBar {
  height: 5px;
  border-radius: 99px;
  background: color-mix(in srgb, var(--dsw-alias-label-secondary) 34%, transparent);
}
.dpr-motifRow.isActive .dpr-motifBar { background: var(--dsw-alias-brand-primary); }
.dpr-motifBarZh { opacity: 0.7; }
.dpr-motifDot {
  width: 3px;
  height: 3px;
  flex: none;
  border-radius: 50%;
  background: var(--dsw-alias-label-secondary);
  opacity: 0.5;
}
.dpr-motifLarge { max-width: 290px; gap: 13px; }
.dpr-motifLarge .dpr-motifBar { height: 6px; }
.dpr-artCaption {
  color: var(--dsw-alias-label-secondary);
  font-family: var(--dpr-serif);
  font-size: 12px;
  line-height: 1.55;
}
.dpr-artCaption strong {
  display: block;
  color: var(--dsw-alias-label-primary);
  font-weight: 500;
}
.dpr-cardGrid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px;
  margin-top: 18px;
}
.dpr-card {
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: 280px;
  padding: 24px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 15px;
  background: var(--dsw-alias-bg-layer-1);
  cursor: pointer;
  text-align: left;
  transition: transform 160ms ease, border-color 160ms ease, box-shadow 160ms ease;
}
@media (hover: hover) {
  .dpr-card:hover {
    transform: translateY(-2px);
    border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 28%, var(--dsw-alias-border-l1));
    box-shadow: 0 12px 30px color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent);
  }
}
.dpr-deleteButton {
  position: absolute;
  top: 12px;
  right: 12px;
  z-index: 4;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: 1px solid var(--dpr-line);
  border-radius: 50%;
  background: color-mix(in srgb, var(--dpr-paper-card) 92%, transparent);
  color: var(--dpr-muted);
  cursor: pointer;
  opacity: 0;
  transition: opacity 120ms ease, color 120ms ease, border-color 120ms ease;
}
.dpr-feature:hover .dpr-deleteButton,
.dpr-card:hover .dpr-deleteButton,
.dpr-deleteButton:focus-visible { opacity: 1; }
.dpr-deleteButton:hover { color: #9c4335; border-color: color-mix(in srgb, #9c4335 35%, var(--dpr-line)); }
@media (hover: none) { .dpr-deleteButton { opacity: 1; } }
.dpr-deleteBackdrop {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: color-mix(in srgb, #2b2118 28%, transparent);
  backdrop-filter: blur(3px);
}
.dpr-deleteDialog {
  width: min(420px, 100%);
  padding: 24px;
  border: 1px solid var(--dpr-line);
  border-radius: 14px;
  background: var(--dpr-paper-card);
  box-shadow: 0 24px 60px rgba(66, 43, 24, 0.2);
}
.dpr-deleteTitle { margin: 8px 0 8px; font-size: 20px; font-weight: 650; color: var(--dpr-ink); }
.dpr-deleteBody { margin: 0; color: var(--dpr-muted); font-size: 12.5px; line-height: 1.75; }
.dpr-deleteName {
  margin: 14px 0 0;
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--dpr-paper-sunken);
  color: var(--dpr-ink-soft);
  font-family: var(--dpr-serif);
  font-size: 13px;
  line-height: 1.5;
}
.dpr-deleteError { margin: 10px 0 0; color: #9c4335; font-size: 11.5px; }
.dpr-deleteActions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 20px; }
.dpr-deleteCancel, .dpr-deleteConfirm {
  height: 32px;
  padding: 0 14px;
  border-radius: 8px;
  font-family: var(--dpr-sans);
  font-size: 12px;
  cursor: pointer;
}
.dpr-deleteCancel { border: 1px solid var(--dpr-line); background: transparent; color: var(--dpr-ink-soft); }
.dpr-deleteConfirm { border: 1px solid #9c4335; background: #9c4335; color: #fff8f1; }
.dpr-deleteCancel:disabled, .dpr-deleteConfirm:disabled { opacity: 0.55; cursor: default; }
.dpr-cardTop {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 24px;
}
.dpr-cardIndex {
  color: var(--dsw-alias-label-secondary);
  font-family: var(--dpr-serif);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.06em;
}
.dpr-card .dpr-motif { max-width: 150px; gap: 7px; }
.dpr-card .dpr-motifBar { height: 4px; }
.dpr-card .dpr-motifHead { font-size: 8px; }
.dpr-cardTitle {
  color: var(--dsw-alias-label-primary);
  font-family: var(--dpr-serif);
  font-size: clamp(20px, 2.2vw, 26px);
  font-weight: 500;
  letter-spacing: -0.025em;
  line-height: 1.12;
  text-wrap: balance;
}
.dpr-card .dpr-zhTitle { font-size: 14px; }
.dpr-card .dpr-preview { margin-top: 12px; -webkit-line-clamp: 2; font-size: 12.5px; }
.dpr-card .dpr-cardMeta { margin-top: 18px; font-size: 9.5px; }
.dpr-card .dpr-cardCta { padding-top: 16px; font-size: 11.5px; }
.dpr-empty {
  display: grid;
  grid-template-columns: minmax(220px, 0.7fr) minmax(0, 1.3fr);
  align-items: center;
  gap: clamp(28px, 5vw, 64px);
  margin-top: 18px;
  padding: clamp(30px, 5vw, 58px);
  border: 1px dashed var(--dsw-alias-border-l2);
  border-radius: 18px;
  background:
    linear-gradient(140deg, color-mix(in srgb, var(--dsw-alias-brand-primary) 5%, transparent), transparent 55%),
    var(--dsw-alias-bg-layer-1);
}
.dpr-emptyArt {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 190px;
  padding: 22px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 14px;
  background: var(--dsw-alias-bg-layer-2);
}
.dpr-emptyTitle {
  margin-top: 14px;
  font-family: var(--dpr-serif);
  font-size: clamp(28px, 3.4vw, 40px);
  font-weight: 500;
  letter-spacing: -0.03em;
  line-height: 1.08;
}
.dpr-emptyText {
  max-width: 540px;
  margin-top: 14px;
  color: var(--dsw-alias-label-secondary);
  font-size: 14px;
  line-height: 1.7;
}
.dpr-command {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  margin-top: 20px;
  padding: 8px 11px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 12px;
}
.dpr-command::before {
  content: '›';
  color: var(--dsw-alias-brand-primary);
  font-family: var(--dpr-sans);
  font-size: 16px;
  line-height: 1;
}
.dpr-emptyHint {
  margin-top: 12px;
  color: var(--dsw-alias-label-secondary);
  font-size: 11.5px;
}
.dpr-footer {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 28px;
  margin-top: 40px;
  padding-top: 18px;
  border-top: 1px solid var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  line-height: 1.65;
}
.dpr-footer span:first-child { max-width: 580px; }
.dpr-footerMark { color: var(--dsw-alias-brand-primary); flex: none; opacity: 0.75; }
.dpr-back {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 30px;
  padding: 0 6px 0 0;
  border: 0;
  background: none;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  cursor: pointer;
}
@media (hover: hover) { .dpr-back:hover { color: var(--dsw-alias-label-primary); } }
.dpr-readerBar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  min-height: 42px;
  padding: 2px 0 18px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
}
.dpr-readerBarLeft { display: flex; align-items: center; gap: 10px; min-width: 0; }
.dpr-readerBarRight {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 10px;
}
.dpr-readingBadge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--dsw-alias-label-secondary);
  font-size: 10px;
  font-weight: 650;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  white-space: nowrap;
}
.dpr-readingBadge::before {
  content: '';
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--dsw-alias-brand-primary);
}
.dpr-activeCount {
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.dpr-draftTag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 28%, var(--dsw-alias-border-l1));
  border-radius: 999px;
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 7%, transparent);
  color: var(--dsw-alias-brand-primary);
  font-size: 9.5px;
  font-weight: 650;
  letter-spacing: 0.02em;
  text-transform: none;
  white-space: nowrap;
}
.dpr-draftStatus {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 8px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 26%, var(--dsw-alias-border-l1));
  border-radius: 999px;
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 6%, transparent);
  color: var(--dsw-alias-label-secondary);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.dpr-draftDot {
  width: 6px;
  height: 6px;
  flex: none;
  border-radius: 50%;
  background: var(--dsw-alias-brand-primary);
  animation: dprDraftPulse 1.7s ease-in-out infinite;
}
.dpr-draftPercent { color: var(--dsw-alias-brand-primary); font-weight: 700; }
@keyframes dprDraftPulse {
  0%, 100% { opacity: 0.35; transform: scale(0.85); }
  50% { opacity: 1; transform: scale(1); }
}
.dpr-clear {
  padding: 3px 0;
  border: 0;
  background: none;
  color: var(--dsw-alias-brand-primary);
  font-size: 11px;
  cursor: pointer;
}
.dpr-paperHead {
  max-width: 1040px;
  padding: clamp(48px, 6.5vw, 84px) 0 clamp(36px, 4.5vw, 52px);
}
.dpr-paperHead.dpr-paperHeadPdf {
  padding-top: clamp(34px, 4.5vw, 58px);
  padding-bottom: clamp(24px, 3vw, 34px);
}
.dpr-paperTopline {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 9px;
  margin-bottom: 23px;
}
.dpr-paperTitle {
  max-width: 1020px;
  color: var(--dsw-alias-label-primary);
  font-family: var(--dpr-serif);
  font-size: clamp(36px, 5vw, 68px);
  font-weight: 500;
  letter-spacing: -0.04em;
  line-height: 1.015;
  text-wrap: balance;
  overflow-wrap: anywhere;
}
.dpr-paperTitleZh {
  max-width: 880px;
  margin-top: 14px;
  color: var(--dsw-alias-label-secondary);
  font-family: var(--dpr-serif);
  font-size: clamp(19px, 2vw, 26px);
  font-weight: 500;
  letter-spacing: -0.018em;
  line-height: 1.42;
  text-wrap: balance;
}
.dpr-paperSubtitle {
  max-width: 760px;
  margin-top: 18px;
  color: var(--dsw-alias-label-secondary);
  font-size: 14px;
  line-height: 1.68;
  text-wrap: pretty;
}
.dpr-paperSubtitleZh {
  display: block;
  margin-top: 3px;
  font-size: 13px;
  opacity: 0.86;
}
.dpr-byline {
  max-width: 960px;
  margin-top: 32px;
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  line-height: 1.6;
}
.dpr-metaLine {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 14px;
  margin-top: 12px;
  color: var(--dsw-alias-label-secondary);
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.09em;
  text-transform: uppercase;
}
.dpr-metaLine span { white-space: nowrap; }
.dpr-metaLine .dpr-metaSep { opacity: 0.42; }
.dpr-sourceLink {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--dsw-alias-brand-primary);
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-decoration: none;
  text-transform: uppercase;
}
@media (hover: hover) { .dpr-sourceLink:hover { text-decoration: underline; text-underline-offset: 4px; } }
.dpr-guide {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  margin: 0 0 30px;
  padding: 11px 14px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 9px;
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 65%, transparent);
  color: var(--dsw-alias-label-secondary);
  font-size: 11.5px;
  line-height: 1.6;
}
.dpr-guide svg { flex: none; margin-top: 1px; color: var(--dsw-alias-brand-primary); }
.dpr-readingLayout { width: 100%; }
.dpr-pdfTag {
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 32%, var(--dsw-alias-border-l1));
  color: var(--dsw-alias-brand-primary);
}
.dpr-processing {
  max-width: 920px;
  padding-top: clamp(42px, 7vw, 82px);
}
.dpr-processingHero { max-width: 760px; }
.dpr-processingTitle {
  margin-top: 2px;
  color: var(--dsw-alias-label-primary);
  font-family: var(--dpr-serif);
  font-size: clamp(38px, 5.6vw, 64px);
  font-weight: 500;
  letter-spacing: -0.038em;
  line-height: 1.02;
  text-wrap: balance;
}
.dpr-processingNote { margin: 12px 0 0; color: var(--dpr-accent); font-size: 11.5px; line-height: 1.65; }
.dpr-processingSubtitle {
  max-width: 620px;
  margin-top: 16px;
  color: var(--dsw-alias-label-secondary);
  font-size: 14px;
  line-height: 1.7;
}
.dpr-progressCard {
  margin-top: clamp(28px, 4vw, 44px);
  padding: clamp(22px, 3vw, 30px);
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 16px;
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: 0 16px 48px color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent);
}
.dpr-progressFile {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 6px 12px;
  margin-bottom: 22px;
  padding-bottom: 13px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
}
.dpr-progressFile .dpr-paneTitle { color: var(--dsw-alias-label-secondary); }
.dpr-progressFile > span:last-child {
  min-width: 0;
  color: var(--dsw-alias-label-primary);
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 11px;
  overflow-wrap: anywhere;
}
.dpr-progressHead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
}
.dpr-progressStage {
  color: var(--dsw-alias-label-primary);
  font-family: var(--dpr-serif);
  font-size: 20px;
  font-weight: 500;
  letter-spacing: -0.015em;
}
.dpr-progressError { color: var(--dsw-alias-state-error-primary); font-family: var(--dpr-serif); font-size: 20px; font-weight: 500; }
.dpr-progressPercent {
  color: var(--dsw-alias-label-secondary);
  font-family: var(--dpr-serif);
  font-size: 18px;
  font-variant-numeric: tabular-nums;
}
.dpr-progressTrack {
  position: relative;
  height: 7px;
  margin-top: 16px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2);
}
.dpr-progressTrack.isError { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 14%, var(--dsw-alias-bg-layer-2)); }
.dpr-progressTrack.isWorking .dpr-progressFill { position: relative; overflow: hidden; }
.dpr-progressTrack.isWorking .dpr-progressFill::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(100deg, transparent 0%, rgba(255,255,255,0.42) 45%, transparent 100%);
  transform: translateX(-100%);
  animation: dpr-progressSweep 1.8s ease-in-out infinite;
}
@keyframes dpr-progressSweep { to { transform: translateX(100%); } }
.dpr-progressElapsed { margin-left: 10px; color: var(--dsw-alias-label-secondary); font-size: 10px; font-variant-numeric: tabular-nums; }
.dpr-progressFill {
  display: block;
  height: 100%;
  border-radius: inherit;
  background:
    linear-gradient(90deg, color-mix(in srgb, var(--dsw-alias-brand-primary) 80%, transparent), var(--dsw-alias-brand-primary));
  transition: width 600ms ease;
}
.dpr-progressFill::after {
  content: '';
  display: block;
  width: 100%;
  height: 100%;
  background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--dsw-alias-bg-base) 45%, transparent), transparent);
  animation: dpr-progress-sheen 1.8s ease-in-out infinite;
}
@keyframes dpr-progress-sheen {
  0% { transform: translateX(-100%); }
  100% { transform: translateX(100%); }
}
.dpr-feed {
  margin-top: 18px;
  overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 12px;
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 52%, var(--dsw-alias-bg-layer-1));
}
.dpr-feedHead {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 13px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-secondary);
  font-size: 9.5px;
  font-weight: 600;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}
.dpr-feedHead svg { flex: none; color: var(--dsw-alias-brand-primary); }
.dpr-feedState {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
  color: var(--dsw-alias-label-secondary);
  font-size: 9.5px;
  font-weight: 500;
  letter-spacing: 0.02em;
  text-transform: none;
}
.dpr-feedState[data-live='true'] { color: var(--dsw-alias-brand-primary); }
.dpr-feedState[data-live='true']::before {
  content: '';
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  animation: dpr-feedPulse 1.5s ease-in-out infinite;
}
@keyframes dpr-feedPulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.35; }
}
.dpr-feedBody {
  max-height: min(52vh, 440px);
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 4px 14px 8px;
  scrollbar-width: thin;
}
.dpr-feedBody:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: -2px;
}
.dpr-feedEmpty {
  padding: 22px 2px;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 1.7;
}
.dpr-feedRow {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr);
  gap: 9px;
  padding: 9px 0;
  border-bottom: 1px dashed color-mix(in srgb, var(--dsw-alias-border-l1) 70%, transparent);
}
.dpr-feedRow:last-child { border-bottom: 0; }
.dpr-feedRail {
  display: flex;
  justify-content: center;
  padding-top: 2px;
  color: var(--dsw-alias-label-secondary);
}
.dpr-feedRail svg { flex: none; }
.dpr-feedRow[data-kind='thinking'] .dpr-feedRail,
.dpr-feedRow[data-kind='notice'] .dpr-feedRail { color: var(--dsw-alias-brand-primary); }
.dpr-feedRow[data-kind='tool'][data-status='running'] .dpr-feedRail { color: var(--dsw-alias-brand-primary); }
.dpr-feedRow[data-kind='error'] .dpr-feedRail { color: var(--dsw-alias-state-error-primary); }
.dpr-feedRowMain { min-width: 0; }
.dpr-feedToggle {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.dpr-feedToggle:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 3px;
  border-radius: 4px;
}
.dpr-feedChevron {
  display: inline-flex;
  flex: none;
  color: var(--dsw-alias-label-secondary);
  transition: transform 160ms ease;
}
.dpr-feedRow[data-open='true'] .dpr-feedChevron { transform: rotate(90deg); }
.dpr-feedTitle {
  flex: none;
  color: var(--dsw-alias-label-primary);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.02em;
}
.dpr-feedTitle[data-live='true'] {
  background: linear-gradient(90deg, var(--dsw-alias-label-secondary) 20%, var(--dsw-alias-label-primary) 45%, var(--dsw-alias-label-secondary) 70%);
  background-size: 220% 100%;
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  animation: dpr-feedShimmer 1.8s linear infinite;
}
@keyframes dpr-feedShimmer {
  0% { background-position: 120% 0; }
  100% { background-position: -120% 0; }
}
.dpr-feedToolName {
  flex: none;
  padding: 1px 6px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 5px;
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 70%, transparent);
  color: var(--dsw-alias-label-primary);
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 10px;
  line-height: 1.5;
}
.dpr-feedSummary {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  color: var(--dsw-alias-label-secondary);
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 10.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dpr-feedStatus {
  flex: none;
  margin-left: auto;
  color: var(--dsw-alias-label-secondary);
  font-size: 9.5px;
  font-weight: 600;
  letter-spacing: 0.04em;
  white-space: nowrap;
}
.dpr-feedStatus[data-status='running'] { color: var(--dsw-alias-brand-primary); }
.dpr-feedStatus[data-status='error'] { color: var(--dsw-alias-state-error-primary); }
.dpr-feedDuration {
  flex: none;
  color: var(--dsw-alias-label-secondary);
  font-size: 9.5px;
  font-variant-numeric: tabular-nums;
}
.dpr-feedBodyText {
  margin: 7px 0 0;
  color: var(--dsw-alias-label-primary);
  font-size: 12.5px;
  line-height: 1.7;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.dpr-feedThinkBody {
  margin: 8px 0 0;
  padding: 10px 12px;
  max-height: 280px;
  overflow-y: auto;
  border-left: 2px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 40%, transparent);
  border-radius: 0 8px 8px 0;
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 70%, transparent);
  color: var(--dsw-alias-label-secondary);
  font-size: 11.5px;
  line-height: 1.75;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.dpr-feedPreLabel {
  margin: 9px 0 4px;
  color: var(--dsw-alias-label-secondary);
  font-size: 9.5px;
  font-weight: 600;
  letter-spacing: 0.1em;
  text-transform: uppercase;
}
.dpr-feedPre {
  margin: 0;
  padding: 9px 11px;
  max-height: 240px;
  overflow: auto;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 10.5px;
  line-height: 1.6;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.dpr-feedError {
  margin: 6px 0 0;
  color: var(--dsw-alias-state-error-primary);
  font-size: 12px;
  line-height: 1.7;
}
.dpr-feedNotice {
  margin: 4px 0 0;
  color: var(--dsw-alias-brand-primary);
  font-size: 12px;
  line-height: 1.7;
}
.dpr-feedNotice[data-tone='muted'] { color: var(--dsw-alias-label-secondary); }
.dpr-feedNotice[data-tone='error'] { color: var(--dsw-alias-state-error-primary); }
.dpr-feedRow[data-tone='muted'] .dpr-feedRail { color: var(--dsw-alias-label-secondary); }
.dpr-feedRow[data-tone='error'] .dpr-feedRail { color: var(--dsw-alias-state-error-primary); }
.dpr-feedTruncated {
  margin: 4px 0 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 9.5px;
}
@media (max-width: 640px) {
  .dpr-feedBody { max-height: 60vh; }
  .dpr-feedSummary { display: none; }
}
.dpr-progressFoot {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 18px;
  margin-top: 24px;
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  line-height: 1.6;
}
.dpr-progressPath {
  max-width: 58%;
  overflow-wrap: anywhere;
  color: var(--dsw-alias-label-secondary);
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 9.5px;
  text-align: right;
}
.dpr-progressLive { color: var(--dsw-alias-label-secondary); }
.dpr-progressErrorBox {
  margin-top: 22px;
  padding: 14px 15px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 30%, var(--dsw-alias-border-l1));
  border-radius: 9px;
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 6%, transparent);
  color: var(--dsw-alias-label-primary);
  font-size: 12.5px;
  line-height: 1.7;
}
.dpr-progressErrorHint { margin-top: 5px; color: var(--dsw-alias-label-secondary); font-size: 11px; }
.dpr-progressErrorBox .dpr-button { margin-top: 14px; }
@media (prefers-reduced-motion: reduce) {
  .dpr-progressFill, .dpr-progressFill::after { animation: none; transition: none; }
  .dpr-feedState[data-live='true']::before, .dpr-feedTitle[data-live='true'] { animation: none; }
}
.dpr-readingSpread {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: clamp(30px, 3.4vw, 52px);
  align-items: start;
}
.dpr-translationArticle {
  min-width: 0;
  max-width: none;
  padding-bottom: 46px;
}
.dpr-zhSection { margin-bottom: 42px; scroll-margin-top: 76px; }
.dpr-zhSection:last-child { margin-bottom: 0; }
.dpr-zhSectionHead { margin: 0 0 18px; }
.dpr-zhSectionKicker { display: none; }
.dpr-zhSectionHeading {
  margin: 0;
  padding: 0;
  border: 0;
  color: var(--dsw-alias-label-primary);
  font-family: 'Noto Sans SC', 'Noto Sans CJK SC', 'Source Han Sans SC', 'Source Han Sans CN', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  font-size: clamp(27px, 2.2vw, 30px);
  font-weight: 700;
  letter-spacing: 0.012em;
  line-height: 1.4;
  text-wrap: balance;
}
.dpr-zhParagraph {
  max-width: none;
  margin: 0 0 30px;
  color: var(--dsw-alias-label-primary);
  font-family: 'Noto Sans SC', 'Noto Sans CJK SC', 'Source Han Sans SC', 'Source Han Sans CN', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  font-size: 18px;
  line-height: 1.9;
  letter-spacing: 0.012em;
  text-align: left;
  text-indent: 2em;
  word-break: break-word;
  hyphens: none;
  text-wrap: pretty;
}
.dpr-zhParagraph:last-child { margin-bottom: 0; }
.dpr-zhSection[data-section='abstract'] .dpr-zhParagraph {
  color: var(--dsw-alias-label-primary);
  font-size: 18.5px;
  line-height: 1.85;
}
.dpr-rich {
  display: inline;
  font: inherit;
  color: inherit;
  line-height: inherit;
}
.dpr-rich > div {
  display: inline;
  margin: 0;
  font: inherit;
  color: inherit;
  line-height: inherit;
}
.dpr-rich > div > p,
.dpr-rich p {
  display: inline;
  margin: 0;
}
.dpr-rich .katex-display {
  display: block;
  margin: 0.45em 0;
  overflow-x: auto;
  overflow-y: hidden;
}
.dpr-rich pre,
.dpr-rich ul,
.dpr-rich ol,
.dpr-rich blockquote {
  display: block;
  margin: 0.4em 0;
}
.dpr-rich .katex { font-size: 1.03em; }
.dpr-rich .katex-mathml { user-select: none; }
.dpr-equationBody .dpr-rich,
.dpr-equationBody .dpr-rich > div {
  display: block;
  text-align: center;
}
.dpr-zhSentence {
  border-radius: 3px;
  cursor: pointer;
  transition: background-color 110ms ease, color 110ms ease;
  -webkit-box-decoration-break: clone;
  box-decoration-break: clone;
}
@media (hover: hover) {
  .dpr-zhSentence:hover {
    background: color-mix(in srgb, var(--dsw-alias-label-primary) 4.5%, transparent);
  }
}
.dpr-zhSentence[data-active='true'] {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 13%, transparent);
  color: var(--dsw-alias-label-primary);
}
.dpr-zhSentence:focus-visible {
  outline: 1px dashed color-mix(in srgb, var(--dsw-alias-brand-primary) 62%, transparent);
  outline-offset: 3px;
}
.dpr-zhPending {
  padding: 0 2px;
  border-radius: 3px;
  background: color-mix(in srgb, var(--dsw-alias-label-secondary) 7%, transparent);
  color: var(--dsw-alias-label-secondary);
  animation: dprPendingPulse 2.1s ease-in-out infinite;
}
.dpr-zhSentence.dpr-zhPending[data-active='true'] {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 13%, transparent);
  color: var(--dsw-alias-label-secondary);
}
@keyframes dprPendingPulse {
  0%, 100% { opacity: 0.6; }
  50% { opacity: 0.92; }
}
.dpr-zhNumberedSubhead {
  display: block;
  margin: 30px 0 10px;
  color: var(--dsw-alias-label-primary);
  font-family: 'Noto Sans SC', 'Noto Sans CJK SC', 'Source Han Sans SC', 'Source Han Sans CN', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  font-size: 23px;
  font-weight: 700;
  letter-spacing: 0.01em;
  line-height: 1.55;
}
.dpr-zhParagraph > .dpr-zhNumberedSubhead:first-child { margin-top: 0; }
.dpr-zhParagraph:has(> .dpr-zhNumberedSubhead:first-child) { text-indent: 0; }
.dpr-zhRunin {
  font-weight: 700;
  letter-spacing: 0.016em;
  margin-right: 0.5em;
}
.dpr-mediaNotes {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  width: 100%;
  margin: 0 auto 34px;
}
.dpr-mediaNote {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  width: min(100%, 620px);
  margin: 0 auto;
  padding: 14px 18px;
  border: 1px dashed color-mix(in srgb, var(--dsw-alias-brand-primary) 28%, var(--dsw-alias-border-l1));
  border-radius: 12px;
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 3%, transparent);
  color: var(--dsw-alias-label-secondary);
  text-align: center;
  cursor: pointer;
  transition: border-color 120ms ease, background-color 120ms ease, border-style 120ms ease;
}
@media (hover: hover) {
  .dpr-mediaNote:hover {
    border-style: solid;
    border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 46%, var(--dsw-alias-border-l1));
    background: color-mix(in srgb, var(--dsw-alias-brand-primary) 6%, transparent);
  }
}
.dpr-mediaNote[data-active='true'] {
  border-style: solid;
  border-color: var(--dsw-alias-brand-primary);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, transparent);
}
.dpr-mediaNoteLabel {
  flex: none;
  padding: 1px 7px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent);
  color: var(--dsw-alias-brand-primary);
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.04em;
  line-height: 1.7;
  white-space: nowrap;
}
.dpr-mediaNoteCaption {
  color: var(--dsw-alias-label-primary);
  font-size: 13.5px;
  line-height: 1.65;
  text-align: center;
}
.dpr-mediaNotePage {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--dsw-alias-label-secondary);
  font-size: 9.5px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.dpr-mediaNote svg { color: var(--dsw-alias-label-secondary); }
.dpr-untranslatedItem[data-active='true'] {
  border-color: var(--dsw-alias-brand-primary);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 6%, transparent);
}
.dpr-pdfMediaHotspot {
  position: absolute;
  z-index: 2;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  cursor: pointer;
  transition: background-color 140ms ease, box-shadow 140ms ease;
}
@media (hover: hover) {
  .dpr-pdfMediaHotspot:hover {
    background: color-mix(in srgb, var(--dsw-alias-brand-primary) 5%, transparent);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--dsw-alias-brand-primary) 34%, transparent);
  }
}
.dpr-pdfMediaHotspot[data-active='true'] {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, transparent);
  box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--dsw-alias-brand-primary) 46%, transparent);
}
.dpr-pdfScroll.isPanMode .dpr-pdfMediaHotspot { pointer-events: none; }
.dpr-askPopWrap {
  position: fixed;
  z-index: 80;
}
.dpr-askNotch {
  position: absolute;
  left: var(--dpr-ask-notch-x, 28px);
  z-index: 0;
  width: 10px;
  height: 10px;
  background: var(--dpr-paper-card);
  border: 1px solid var(--dpr-line);
  transform: rotate(45deg);
  pointer-events: none;
}
.dpr-askPopWrap[data-placement='below'] .dpr-askNotch { top: -5px; }
.dpr-askPopWrap[data-placement='above'] .dpr-askNotch { bottom: -5px; }
.dpr-askPopover {
  position: relative;
  animation: dpr-popIn 150ms cubic-bezier(0.2, 0.8, 0.2, 1);
  z-index: 1;
  overflow-y: auto;
  padding: 11px 13px 10px;
  border: 1px solid var(--dpr-line);
  border-radius: 14px;
  background:
    radial-gradient(420px 200px at 100% 0%, color-mix(in srgb, var(--dpr-accent) 5%, transparent), transparent 64%),
    var(--dpr-paper-card);
  box-shadow:
    0 18px 48px color-mix(in srgb, var(--dpr-ink) 20%, transparent),
    0 1px 2px color-mix(in srgb, var(--dpr-ink) 9%, transparent);
  color: var(--dpr-ink);
  scrollbar-width: thin;
}
.dpr-askPopHeader { display: flex; align-items: center; gap: 8px; min-width: 0; }
.dpr-askPopLead {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: none;
  color: var(--dpr-ink);
  font-family: var(--dpr-sans);
  font-size: 11.5px;
  font-weight: 600;
  letter-spacing: 0.01em;
}
.dpr-askPopMark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 24px;
  height: 24px;
  border: 1px solid var(--dpr-line);
  border-radius: 7px;
  background: var(--dpr-paper-bg);
  color: var(--dpr-accent);
}
.dpr-askPopMeta {
  margin-left: auto;
  overflow: hidden;
  color: var(--dpr-muted);
  font-size: 9px;
  line-height: 1.5;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dpr-askPopClose {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--dpr-muted);
  font-size: 17px;
  line-height: 1;
  cursor: pointer;
}
@media (hover: hover) { .dpr-askPopClose:hover { background: var(--dpr-paper-sunken); color: var(--dpr-ink); } }
.dpr-askPopQuestion {
  display: -webkit-box;
  max-height: 38px;
  margin: 9px 0 0;
  overflow: hidden;
  color: var(--dpr-muted);
  font-size: 11px;
  line-height: 1.65;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
.dpr-askPopInput {
  display: block;
  width: 100%;
  min-height: 27px;
  max-height: 128px;
  margin: 3px 0 0;
  padding: 8px 1px 5px;
  overflow-y: auto;
  border: 0;
  background: transparent;
  color: var(--dpr-ink);
  font-family: var(--dpr-sans);
  font-size: 13.5px;
  line-height: 1.65;
  resize: none;
  outline: none;
}
.dpr-askPopInput::placeholder { color: var(--dpr-muted); }
.dpr-askPopFooter {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 3px;
  padding-top: 7px;
  border-top: 1px solid var(--dpr-line);
}
.dpr-askPopHint { color: var(--dpr-muted); font-size: 9px; letter-spacing: 0.02em; }
.dpr-askPopAskActions { display: inline-flex; align-items: center; gap: 8px; }
.dpr-askPopTools { display: inline-flex; align-items: center; gap: 2px; min-width: 0; }
.dpr-askPopTool {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 5px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dpr-muted);
  font-family: var(--dpr-sans);
  font-size: 10px;
  cursor: pointer;
  transition: background-color 110ms ease, color 110ms ease;
}
.dpr-askPopTool svg { width: 13px; height: 13px; }
@media (hover: hover) {
  .dpr-askPopTool:hover { background: var(--dpr-paper-sunken); color: var(--dpr-ink); }
}
.dpr-askPopFeedback { margin-left: 3px; color: var(--dpr-accent); font-size: 9.5px; white-space: nowrap; }
.dpr-askPopSend {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 11px;
  border: 0;
  border-radius: 8px;
  background: var(--dpr-accent);
  color: var(--dpr-paper-card);
  font-family: var(--dpr-sans);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: 0 3px 10px color-mix(in srgb, var(--dpr-accent) 20%, transparent);
  transition: opacity 110ms ease, transform 110ms ease;
}
.dpr-askPopSend:disabled {
  opacity: 1;
  background: color-mix(in srgb, var(--dpr-accent) 12%, var(--dpr-paper-card));
  color: color-mix(in srgb, var(--dpr-accent) 58%, var(--dpr-muted));
  cursor: default;
  box-shadow: none;
}
@media (hover: hover) { .dpr-askPopSend:not(:disabled):hover { transform: translateY(-1px); } }
.dpr-askPopRunning {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-top: 10px;
  color: var(--dpr-muted);
  font-size: 10.5px;
  line-height: 1.6;
}
.dpr-askAvatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: var(--dpr-accent);
  color: var(--dpr-paper-card);
  font-family: var(--dpr-serif);
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
}
@media (prefers-reduced-motion: reduce) { .dpr-askSpinner { animation: none; } }
.dpr-askSpinner {
  width: 11px;
  height: 11px;
  flex: none;
  border: 1.5px solid color-mix(in srgb, var(--dpr-accent) 26%, transparent);
  border-top-color: var(--dpr-accent);
  border-radius: 50%;
  animation: dpr-spin 0.8s linear infinite;
}
.dpr-askPopError {
  margin-top: 8px;
  padding: 7px 9px;
  border: 1px solid color-mix(in srgb, var(--dpr-error) 28%, var(--dpr-line));
  border-radius: 7px;
  background: color-mix(in srgb, var(--dpr-error) 7%, transparent);
  color: var(--dpr-error);
  font-size: 10.5px;
  line-height: 1.6;
}
.dpr-askPopAnswer { margin-top: 11px; padding-top: 10px; border-top: 1px solid var(--dpr-line); }
.dpr-askPopAnswerHead { display: flex; align-items: center; gap: 6px; color: var(--dpr-muted); font-size: 10px; }
.dpr-askPopState { margin-left: auto; color: var(--dpr-muted); font-size: 9px; letter-spacing: 0.06em; }
.dpr-askPopAnswerBody {
  margin-top: 8px;
  color: var(--dpr-ink);
  font-family: var(--dpr-sans);
  font-size: 13px;
  line-height: 1.85;
  letter-spacing: 0.005em;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.dpr-askPopDone { display: flex; justify-content: flex-end; margin-top: 9px; }
.dpr-askPopGhost {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 8px;
  border: 1px solid var(--dpr-line);
  border-radius: 7px;
  background: transparent;
  color: var(--dpr-muted);
  font-size: 10px;
  cursor: pointer;
}
@media (hover: hover) { .dpr-askPopGhost:hover { background: var(--dpr-paper-sunken); color: var(--dpr-ink); } }
@keyframes dpr-popIn {
  from { opacity: 0; transform: translateY(-3px) scale(0.99); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}
@media (prefers-reduced-motion: reduce) {
  .dpr-askPopover { animation: none; }
}
@media (max-width: 520px) {
  .dpr-askPopMeta { display: none; }
  .dpr-askPopover { padding: 10px 11px 9px; }
}
.dpr-pdfSidebar {
  position: sticky;
  top: calc(var(--dsh-frame-top-clearance, 0px) + 20px);
  display: flex;
  flex-direction: column;
  align-self: start;
  min-height: 0;
  height: clamp(520px, calc(100dvh - 170px), 1040px);
  overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 14px;
  background: var(--dsw-alias-bg-layer-1);
}
.dpr-pdfSidebar .dpr-pdfScroll { flex: 1; min-height: 0; }
.dpr-paneHead {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px 12px;
  flex: none;
  min-height: 42px;
  padding: 8px 14px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-2);
}
.dpr-paneTitle {
  color: var(--dsw-alias-label-primary);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.11em;
  text-transform: uppercase;
}
.dpr-paneHead .dpr-sourceLink { margin-left: auto; font-size: 9.5px; }
.dpr-pdfToolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  flex: none;
  padding: 7px 10px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
}
.dpr-pdfPager, .dpr-pdfZoom { display: inline-flex; align-items: center; gap: 2px; }
.dpr-pdfToolButton {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 27px;
  height: 27px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
  transition: background-color 100ms ease, color 100ms ease;
}
@media (hover: hover) {
  .dpr-pdfToolButton:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
}
.dpr-pdfToolLabel { font-family: var(--dpr-sans); font-size: 9px; letter-spacing: 0.02em; }
.dpr-pdfToolButton:disabled { opacity: 0.35; cursor: default; }
.dpr-pdfToolButton.isActive { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent); color: var(--dsw-alias-brand-primary); }
.dpr-pdfPageInput {
  width: 32px;
  height: 25px;
  padding: 0 3px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 5px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 10.5px;
  text-align: center;
  -moz-appearance: textfield;
}
.dpr-pdfPageInput::-webkit-outer-spin-button,
.dpr-pdfPageInput::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
.dpr-pdfPageTotal, .dpr-pdfZoomValue {
  color: var(--dsw-alias-label-secondary);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.dpr-pdfZoomValue { min-width: 34px; text-align: center; }
.dpr-pdfToolbar > .dpr-pdfToolButton:last-child { margin-left: auto; }
.dpr-untranslatedNotice {
  margin: 0 0 34px;
  padding: 15px 17px 14px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 20%, var(--dsw-alias-border-l1));
  border-left: 3px solid var(--dsw-alias-brand-primary);
  border-radius: 2px 10px 10px 2px;
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 5%, transparent);
}
.dpr-untranslatedSummary {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 0;
  color: var(--dsw-alias-label-primary);
  font-size: 12px;
  font-weight: 650;
  letter-spacing: 0.02em;
  cursor: pointer;
  list-style: none;
}
.dpr-untranslatedSummary::-webkit-details-marker { display: none; }
.dpr-untranslatedSummary::after {
  content: '+';
  margin-left: auto;
  color: var(--dsw-alias-label-secondary);
  font-family: var(--dpr-sans);
  font-size: 15px;
  font-weight: 400;
  line-height: 1;
}
.dpr-untranslatedNotice[open] .dpr-untranslatedSummary::after { content: '−'; }
.dpr-untranslatedSummaryTitle { min-width: 0; }
.dpr-untranslatedCount {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 17px;
  height: 17px;
  padding: 0 5px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 999px;
  color: var(--dsw-alias-label-secondary);
  font-size: 9px;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}
.dpr-untranslatedMark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--dsw-alias-brand-primary);
  color: var(--dsw-alias-bg-layer-1);
  font-family: var(--dpr-serif);
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
}
.dpr-untranslatedBody {
  margin: 6px 0 12px 23px;
  color: var(--dsw-alias-label-secondary);
  font-size: 11.5px;
  line-height: 1.65;
}
.dpr-untranslatedList { display: flex; flex-wrap: wrap; gap: 6px; max-height: 250px; margin-left: 23px; overflow: auto; }
.dpr-untranslatedItem {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 1px;
  max-width: 230px;
  padding: 5px 9px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 6px;
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 60%, transparent);
  color: var(--dsw-alias-label-primary);
  text-align: left;
  cursor: pointer;
  transition: border-color 100ms ease, background-color 100ms ease;
}
@media (hover: hover) {
  .dpr-untranslatedItem:hover { border-color: var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); }
}
.dpr-untranslatedItemTop { display: flex; align-items: baseline; gap: 7px; font-size: 10.5px; }
.dpr-untranslatedItemTop strong { font-weight: 650; }
.dpr-untranslatedItemTop span { color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; font-size: 9.5px; }
.dpr-untranslatedCaption {
  display: block;
  max-width: 100%;
  overflow: hidden;
  color: var(--dsw-alias-label-secondary);
  font-size: 9.5px;
  line-height: 1.35;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dpr-pdfScroll.isPanMode { cursor: grab; touch-action: none; }
.dpr-pdfScroll.isPanMode:active { cursor: grabbing; }
.dpr-pdfScroll.isPanMode .dpr-pdfHotspot { pointer-events: none; }
.dpr-pdfScroll.isPanMode .dpr-pdfImage { user-select: none; -webkit-user-drag: none; }
.dpr-pdfScroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 16px;
  overscroll-behavior: contain;
  background:
    linear-gradient(180deg, color-mix(in srgb, var(--dsw-alias-label-primary) 2%, transparent), transparent 120px),
    var(--dsw-alias-bg-layer-2);
  scrollbar-gutter: stable;
}
.dpr-pdfPage {
  position: relative;
  width: calc(var(--dpr-pdf-zoom, 1) * 100%);
  max-width: none;
  margin: 0 auto 16px;
  overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 4px;
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: 0 4px 18px color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent);
}
.dpr-pdfImage {
  display: block;
  width: 100%;
  height: auto;
}
.dpr-pdfPageNo {
  position: absolute;
  top: 7px;
  right: 7px;
  z-index: 2;
  min-width: 22px;
  padding: 2px 6px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 999px;
  background: color-mix(in srgb, var(--dsw-alias-bg-overlay) 88%, transparent);
  color: var(--dsw-alias-label-secondary);
  font-size: 9px;
  font-variant-numeric: tabular-nums;
  line-height: 1.4;
  text-align: center;
  pointer-events: none;
}
.dpr-pdfHotspot {
  position: absolute;
  z-index: 1;
  padding: 0;
  border: 0;
  border-radius: 2px;
  background: transparent;
  cursor: pointer;
  transition: background-color 100ms ease, box-shadow 100ms ease;
}
@media (hover: hover) {
  .dpr-pdfHotspot:hover {
    background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--dsw-alias-brand-primary) 48%, transparent);
  }
}
.dpr-pdfHotspot[data-active='true'] {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 16%, transparent);
  box-shadow: inset 0 0 0 1.5px var(--dsw-alias-brand-primary);
}
.dpr-pdfBodyNote {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  margin: 0 0 16px;
  padding: 10px 13px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 32%, var(--dsw-alias-border-l1));
  border-radius: 9px;
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 6%, transparent);
  color: var(--dsw-alias-label-secondary);
  font-size: 11.5px;
  line-height: 1.6;
}
.dpr-toc { display: none; }
.dpr-tocLabel {
  margin-bottom: 13px;
  color: var(--dsw-alias-label-secondary);
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.16em;
  text-transform: uppercase;
}
.dpr-tocList {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.dpr-tocLink {
  display: block;
  width: 100%;
  padding: 7px 0;
  border: 0;
  background: none;
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  line-height: 1.45;
  text-align: left;
  cursor: pointer;
  transition: color 120ms ease;
}
.dpr-tocLink .dpr-tocZh {
  display: block;
  margin-top: 1px;
  font-size: 10px;
  opacity: 0.64;
}
@media (hover: hover) { .dpr-tocLink:hover { color: var(--dsw-alias-label-primary); } }
.dpr-articleMain { min-width: 0; }
.dpr-columnHeads {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  column-gap: var(--dpr-gutter);
  margin: 0 -14px 4px;
  padding: 0 14px 11px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
}
.dpr-columnHead {
  display: flex;
  align-items: baseline;
  gap: 8px;
  color: var(--dsw-alias-label-secondary);
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.15em;
  text-transform: uppercase;
}
.dpr-columnHead .dpr-columnLang {
  color: var(--dsw-alias-label-secondary);
  font-size: 9px;
  font-weight: 500;
  letter-spacing: 0.06em;
  opacity: 0.62;
  text-transform: none;
}
.dpr-section { padding-top: clamp(38px, 5vw, 56px); scroll-margin-top: 28px; }
.dpr-section:first-child { padding-top: 24px; }
.dpr-sectionHead {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  column-gap: var(--dpr-gutter);
  margin: 0 -14px 14px;
  padding: 0 14px 12px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
}
.dpr-sectionHeading {
  color: var(--dsw-alias-label-primary);
  font-family: var(--dpr-serif);
  font-size: clamp(22px, 2.3vw, 28px);
  font-weight: 500;
  letter-spacing: -0.024em;
  line-height: 1.22;
  text-wrap: balance;
}
.dpr-sectionHeadingZh {
  color: var(--dsw-alias-label-secondary);
  font-family: var(--dpr-serif);
  font-size: clamp(18px, 1.9vw, 23px);
  font-weight: 500;
  letter-spacing: -0.015em;
  line-height: 1.35;
}
.dpr-paragraph + .dpr-paragraph { margin-top: 15px; }
.dpr-pair {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  column-gap: var(--dpr-gutter);
  position: relative;
  margin: 0 -14px;
  padding: 10px 14px;
  border-radius: 9px;
  cursor: pointer;
  transition: background-color 110ms ease, box-shadow 110ms ease;
}
@media (hover: hover) {
  .dpr-pair:hover {
    background: color-mix(in srgb, var(--dsw-alias-label-primary) 3.2%, transparent);
  }
}
.dpr-pair[data-active='true'] {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 11%, transparent);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--dsw-alias-brand-primary) 36%, transparent);
}
.dpr-pair[data-active='true'] .dpr-sentence { color: var(--dsw-alias-label-primary); }
.dpr-cell { min-width: 0; }
.dpr-langTag {
  display: none;
  margin-bottom: 5px;
  color: var(--dsw-alias-brand-primary);
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}
.dpr-sentence {
  display: block;
  color: var(--dsw-alias-label-primary);
  font-size: var(--dsh-content-font-size, 15.5px);
  line-height: 1.82;
  letter-spacing: 0.003em;
  text-wrap: pretty;
  overflow-wrap: break-word;
}
.dpr-cellZh .dpr-sentence {
  color: var(--dsw-alias-label-secondary);
  font-size: calc(var(--dsh-content-font-size, 15.5px) - 0.3px);
  line-height: 1.9;
  letter-spacing: 0.012em;
}
.dpr-pair[data-active='true'] .dpr-cellZh .dpr-sentence { color: var(--dsw-alias-label-primary); }
.dpr-media {
  margin: 30px 0 8px;
  overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 14px;
  background: var(--dsw-alias-bg-layer-1);
}
.dpr-mediaHead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
}
.dpr-mediaLabel {
  color: var(--dsw-alias-label-primary);
  font-family: var(--dpr-serif);
  font-size: 15px;
  font-weight: 600;
  letter-spacing: -0.01em;
}
.dpr-originalBadge {
  flex: none;
  padding: 4px 8px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 999px;
  color: var(--dsw-alias-label-secondary);
  font-size: 8.5px;
  font-weight: 650;
  letter-spacing: 0.075em;
  line-height: 1.25;
  text-align: right;
  text-transform: uppercase;
}
.dpr-figureImage {
  width: 100%;
  height: auto;
  background: var(--dsw-alias-bg-layer-2);
}
.dpr-figurePlaceholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 180px;
  margin: 16px;
  padding: 24px;
  border: 1px dashed var(--dsw-alias-border-l2);
  border-radius: 9px;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 1.6;
  text-align: center;
}
.dpr-figurePlaceholder svg { color: var(--dsw-alias-label-secondary); opacity: 0.7; }
.dpr-caption {
  padding: 14px 17px 17px;
  color: var(--dsw-alias-label-secondary);
  font-size: 11.5px;
  line-height: 1.7;
  text-wrap: pretty;
}
.dpr-tableWrap { padding: 0 16px 17px; overflow-x: auto; }
.dpr-table {
  width: 100%;
  border-collapse: collapse;
  color: var(--dsw-alias-label-primary);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  line-height: 1.5;
}
.dpr-table th {
  padding: 9px 10px;
  border-bottom: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-size: 10px;
  font-weight: 650;
  letter-spacing: 0.035em;
  text-align: left;
  white-space: nowrap;
}
.dpr-table td {
  padding: 9px 10px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  white-space: nowrap;
}
.dpr-table tr:last-child td { border-bottom: 0; }
.dpr-pre {
  margin: 0;
  padding: 16px;
  overflow-x: auto;
  color: var(--dsw-alias-label-primary);
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 11.5px;
  line-height: 1.65;
  white-space: pre;
}
.dpr-equationBody {
  padding: 22px 18px;
  overflow-x: auto;
  color: var(--dsw-alias-label-primary);
  font-family: var(--dpr-serif);
  font-size: 17px;
  line-height: 1.7;
  text-align: center;
  white-space: pre-wrap;
}
.dpr-equationNote {
  padding: 0 18px 16px;
  color: var(--dsw-alias-label-secondary);
  font-size: 11.5px;
  text-align: center;
}
.dpr-paperFooter {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  margin-top: clamp(46px, 6vw, 72px);
  padding-top: 18px;
  border-top: 1px solid var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-secondary);
  font-size: 10.5px;
  font-weight: 650;
  letter-spacing: 0.1em;
  text-transform: uppercase;
}
.dpr-paperFooter .dpr-textButton { text-transform: none; letter-spacing: 0; font-size: 11px; }
.dpr-srOnly {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
  border: 0;
}
.dpr-loadingShell {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding-top: 54px;
}
.dpr-skeleton {
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-2);
  animation: dpr-pulse 1.8s ease-in-out infinite;
}
.dpr-skeletonTitle { width: min(680px, 78%); height: 54px; }
.dpr-skeletonLine { height: 12px; }
.dpr-skeletonLineShort { width: 42%; }
.dpr-skeletonGrid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px;
  margin-top: 22px;
}
.dpr-skeletonCard { height: 220px; }
@keyframes dpr-pulse {
  0%, 100% { opacity: 0.5; }
  50% { opacity: 0.9; }
}
.dpr-errorBox {
  max-width: 640px;
  margin: clamp(46px, 8vw, 100px) auto;
  padding: 34px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 16px;
  background: var(--dsw-alias-bg-layer-1);
  text-align: center;
}
.dpr-errorMark {
  display: inline-grid;
  place-items: center;
  width: 40px;
  height: 40px;
  margin-bottom: 18px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 36%, var(--dsw-alias-border-l1));
  border-radius: 50%;
  color: var(--dsw-alias-state-error-primary);
  font-family: var(--dpr-serif);
  font-size: 20px;
}
.dpr-errorTitle {
  font-family: var(--dpr-serif);
  font-size: 28px;
  font-weight: 500;
  letter-spacing: -0.025em;
}
.dpr-errorBody {
  margin-top: 12px;
  color: var(--dsw-alias-label-secondary);
  font-size: 13px;
  line-height: 1.7;
}
.dpr-errorActions {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 22px;
}
.dpr-readerLoading { padding-top: 2px; }
.dpr-readerLoading .dpr-skeletonTitle { margin-top: 28px; }
.dpr-readerLoadingGrid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 46px;
  margin-top: 44px;
}
.dpr-readerLoadingCol { display: flex; flex-direction: column; gap: 14px; }
@media (prefers-reduced-motion: reduce) {
  .dpr-skeleton { animation: none; }
  .dpr-spin { animation: none; }
  .dpr-feature, .dpr-card, .dpr-cardCta svg, .dpr-iconButton, .dpr-button { transition: none; }
  .dpr-feature:hover, .dpr-card:hover { transform: none; }
}

/* PDF-backed reading uses the whole right half as the viewer and the whole
   left half as a scrollable Chinese column. */
.dpr-page:has(.dpr-shellPdf) {
  height: 100dvh;
  padding: 0;
  overflow: hidden;
}
.dpr-shellPdf {
  position: fixed;
  inset: 0 auto 0 0;
  width: 50vw;
  max-width: none;
  height: 100dvh;
  margin: 0;
  padding: 0 max(24px, calc((50vw - 720px) / 2)) 64px;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  z-index: 2;
  background: var(--dpr-paper-bg);
  scrollbar-gutter: stable;
}
.dpr-shellPdf .dpr-readerBar {
  position: sticky;
  top: 0;
  z-index: 6;
  margin: 0 0 10px;
  padding: 14px 0 12px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: var(--dpr-paper-bg);
}
.dpr-shellPdf .dpr-paperHead {
  padding-top: clamp(26px, 3vw, 40px);
  padding-bottom: clamp(20px, 2.6vw, 30px);
}
.dpr-shellPdf .dpr-paperTitle {
  max-width: none;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Noto Sans SC', 'Noto Sans CJK SC', 'Source Han Sans SC', 'Microsoft YaHei', var(--dpr-sans);
  font-size: clamp(30px, 3vw, 40px);
  font-weight: 650;
  letter-spacing: -0.03em;
  line-height: 1.12;
}
.dpr-shellPdf .dpr-paperTitleZh {
  max-width: none;
  margin-top: 10px;
  color: var(--dsw-alias-label-primary);
  font-family: 'Noto Sans SC', 'Noto Sans CJK SC', 'Source Han Sans SC', 'Source Han Sans CN', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  font-size: clamp(18px, 1.55vw, 22px);
  font-weight: 600;
  letter-spacing: 0.015em;
  line-height: 1.5;
}
.dpr-shellPdf .dpr-readingSpread { display: block; }
.dpr-shellPdf .dpr-translationArticle { max-width: none; padding-bottom: 0; }
.dpr-shellPdf .dpr-pdfSidebar {
  position: fixed;
  inset: 0 0 0 auto;
  width: 50vw;
  height: 100dvh;
  max-height: none;
  margin: 0;
  border: 0;
  border-left: 1px solid var(--dsw-alias-border-l1);
  border-radius: 0;
  z-index: 3;
}

@container (min-width: 1080px) {
  .dpr-readingLayout {
    display: grid;
    grid-template-columns: 150px minmax(0, 1fr);
    column-gap: 54px;
    align-items: start;
  }
  .dpr-toc {
    display: block;
    position: sticky;
    top: calc(var(--dsh-frame-top-clearance, 0px) + 22px);
    max-height: calc(100dvh - 80px);
    overflow-y: auto;
    padding-top: 28px;
  }
}

@container (max-width: 1020px) {
  .dpr-readingSpread { grid-template-columns: 1fr; gap: 26px; }
  .dpr-translationArticle { max-width: none; padding-bottom: 0; }
  .dpr-pdfSidebar { position: static; height: 72vh; }
}
@container (max-width: 900px) {
  .dpr-indexHero { grid-template-columns: 1fr; align-items: start; gap: 28px; }
  .dpr-statBox { padding-left: 0; padding-top: 20px; border-left: 0; border-top: 1px solid var(--dsw-alias-border-l1); }
  .dpr-feature { grid-template-columns: 1fr; }
  .dpr-featureArt { border-left: 0; border-top: 1px solid var(--dsw-alias-border-l1); flex-direction: row; align-items: flex-end; }
  .dpr-featureArt .dpr-motif { max-width: 230px; }
  .dpr-cardGrid { grid-template-columns: 1fr; }
}
@container (max-width: 760px) {
  .dpr-indexHero { padding-top: 42px; }
  .dpr-display { font-size: clamp(38px, 11vw, 58px); }
  .dpr-deck { font-size: 14.5px; }
  .dpr-empty { grid-template-columns: 1fr; gap: 26px; }
  .dpr-processing { padding-top: 32px; }
  .dpr-progressHead { align-items: flex-start; }
  .dpr-progressFoot { flex-direction: column; gap: 8px; }
  .dpr-progressPath { max-width: 100%; text-align: left; }
  .dpr-upload { align-items: flex-start; flex-wrap: wrap; }
  .dpr-uploadBody { flex-basis: calc(100% - 60px); }
  .dpr-uploadActions { width: 100%; padding-left: 57px; }
  .dpr-emptyArt { min-height: 140px; }
  .dpr-masthead { align-items: flex-start; }
  .dpr-chip { display: none; }
  .dpr-readerBar { align-items: flex-start; }
  .dpr-readerBarRight { justify-content: flex-end; gap: 7px; }
  .dpr-readingBadge { display: none; }
  .dpr-paperTitle { font-size: clamp(33px, 9.4vw, 48px); }
  .dpr-paperTitleZh { font-size: clamp(18px, 5vw, 22px); }
  .dpr-columnHeads { display: none; }
  .dpr-sectionHead { grid-template-columns: 1fr; row-gap: 4px; }
  .dpr-pair { grid-template-columns: 1fr; row-gap: 12px; margin: 0 0 2px; padding: 12px 0; border-radius: 0; border-bottom: 1px solid var(--dsw-alias-border-l1); }
  .dpr-pair:hover { background: transparent; }
  .dpr-pair[data-active='true'] { margin: 0 -10px; padding: 12px 10px; border-bottom-color: transparent; }
  .dpr-langTag { display: block; }
  .dpr-cellZh { padding-left: 12px; border-left: 1px solid var(--dsw-alias-border-l1); }
  .dpr-pair[data-active='true'] .dpr-cellZh { border-left-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 38%, transparent); }
  .dpr-mediaHead { align-items: flex-start; }
  .dpr-originalBadge { max-width: 150px; }
  .dpr-readerLoadingGrid { grid-template-columns: 1fr; gap: 24px; }
  .dpr-pdfScroll { padding: 12px; }
  .dpr-skeletonGrid { grid-template-columns: 1fr; }
  .dpr-footer { flex-direction: column; gap: 12px; }
  .dpr-paperFooter { flex-direction: column; align-items: flex-start; gap: 12px; }
  .dpr-paperFooter > div { flex-wrap: wrap; }
  .dpr-featureArt { flex-direction: column; align-items: stretch; }
}
@media (max-width: 900px) {
  .dpr-page:has(.dpr-shellPdf) {
    height: 100%;
    padding: calc(16px + env(safe-area-inset-top, 0px)) 0 88px;
    overflow-y: auto;
  }
  .dpr-shellPdf {
    position: static;
    width: auto;
    height: auto;
    padding: 0 clamp(20px, 4vw, 56px) 56px;
    overflow: visible;
    background: transparent;
  }
  .dpr-shellPdf .dpr-readerBar {
    position: static;
    margin: 0;
    padding: 2px 0 18px;
  }
  .dpr-shellPdf .dpr-readingSpread {
    display: grid;
    grid-template-columns: 1fr;
    gap: 26px;
  }
  .dpr-shellPdf .dpr-pdfSidebar {
    position: static;
    width: auto;
    height: 72vh;
    border: 1px solid var(--dsw-alias-border-l1);
    border-radius: 14px;
  }
}
`

    const en = {
      panel: 'Paper reader',
      brand: 'Paper Reader',
      'index.eyebrow': 'Bilingual research library',
      'index.title': 'Papers, side by side.',
      'index.deck': 'Every prose sentence in the original, paired with its Chinese translation. Figures, tables, and equations stay exactly as their authors made them.',
      'index.chip': 'Sentence aligned',
      'index.library': 'Library',
      'index.paperOne': 'paper',
      'index.paperMany': 'papers',
      'index.pairOne': 'sentence pair',
      'index.pairMany': 'sentence pairs',
      'index.sectionOne': 'section',
      'index.sectionMany': 'sections',
      'index.refresh': 'Refresh library',
      'index.featured': 'Featured edition',
      'index.sample': 'Sample',
      'index.open': 'Read side by side',
      'index.translating': 'Translating {percent}%',
      'index.delete': 'Delete paper',
      'index.deleteTitle': 'Delete this paper?',
      'index.deleteBody': 'This removes the paper and its PDF assets from the local library. This cannot be undone.',
      'index.deleteConfirm': 'Delete',
      'index.deleteCancel': 'Cancel',
      'index.deleteError': 'Delete failed: {message}',
      'index.emptyEyebrow': 'The library is empty',
      'index.emptyTitle': 'A quiet shelf.',
      'index.emptyBody': 'Drop a PDF anywhere on this page. DSH extracts the prose, translates each sentence, and opens the finished edition here.',
      'index.emptyHint': 'Open Paper Reader after publishing; the newest edition appears first.',
      'index.emptyCommand': 'Read this paper: paper.pdf',
      'upload.title': 'Add a paper',
      'upload.body': 'Drop a PDF anywhere on this page, or choose one. DSH starts reading and translating it automatically; this panel shows the progress.',
      'upload.button': 'Choose PDF',
      'upload.drop': 'Drop the PDF to upload',
      'upload.dropHint': 'Release anywhere on this page.',
      'upload.uploading': 'Uploading…',
      'upload.saved': 'Uploaded. Starting DSH…',
      'upload.path': 'Saved to {path}',
      'upload.prompt': 'Process the latest uploaded PDF',
      'upload.invalid': 'Please choose a PDF file.',
      'upload.tooLarge': 'The PDF is larger than 80 MiB.',
      'upload.error': 'Upload failed: {message}',
      'upload.timeout': 'The upload timed out. Check the connection and try again.',
      'upload.hint': 'The file stays on this machine.',
      'process.title': 'Preparing your paper',
      'process.subtitle': 'DSH is reading the original PDF and building the sentence-aligned edition. Keep this panel open while it works.',
      'process.uploaded': 'Uploaded',
      'process.starting': 'Starting DSH',
      'process.reading': 'Reading the original PDF',
      'process.translating': 'Translating sentence by sentence',
      'process.publishing': 'Building the PDF edition',
      'process.ready': 'Ready. Opening the reader…',
      'process.waiting': 'Waiting for DSH to start…',
      'process.file': 'Source PDF',
      'process.back': 'Back to library',
      'process.failed': 'Processing did not finish',
      'process.backgroundNote': 'A dedicated import conversation is running this task. You can return to DSH and keep working; it continues in the background.',
      'process.sessionUnavailable': 'A separate import conversation is unavailable. Open a conversation once, then upload the PDF again.',
      'process.sessionCreateFailed': 'Could not create a separate import conversation.',
      'process.sessionCreateTimeout': 'DSH did not create the import conversation in time. Check the browser connection, reload the page, and try again.',
      'process.sessionOpenTimeout': 'The import conversation was created but did not open in time. Reload the page and check the conversation list.',
      'process.elapsed': 'Elapsed {time}',
      'process.timeout': 'No edition appeared after 15 minutes. Check the conversation for the processing result, or upload again.',
      'process.retryHint': 'You can retry from the chat or upload a different PDF.',
      'process.live': 'Import conversation',
      'process.liveBadge': 'Live',
      'process.liveDone': 'Finished',
      'process.feedWaiting': 'Waiting for the first step…',
      'process.think': 'Thinking',
      'process.thinkLive': 'Thinking…',
      'process.toolRunning': 'Running',
      'process.toolDone': 'Done',
      'process.toolFailed': 'Failed',
      'process.arguments': 'Arguments',
      'process.result': 'Result',
      'process.reply': 'Reply',
      'process.truncated': '… truncated ({total} characters)',
      'process.translatingShort': 'Translating…',
      'process.approvalAsked': 'Waiting for approval to run {tool}.',
      'process.approvalAllowed': 'Approved {tool}.',
      'process.approvalRejected': 'Approval rejected for {tool}.',
      'process.approvalCancelled': 'Approval request withdrawn for {tool}.',
      'process.approvalUnavailable': 'No approval answerer for {tool}.',
      'process.retryCount': 'Retrying ({retry}/{max}) in {delay}s: {reason}',
      'process.retrySimple': 'Retrying ({retry}) in {delay}s: {reason}',
      'process.retryStarted': 'Retrying now ({retry}/{max}).',
      'process.stopped': 'The turn stopped before completion.',
      'process.stoppedHint': 'The import conversation stopped before publishing. Check the conversation or upload again.',
      'process.blocked': 'The turn was blocked.',
      'process.maxTokens': 'The step reached its output-token limit; the turn may continue.',
      'process.duration': '{time}s',
      'process.toolFallback': 'tool',
      'overlay.back': 'Back to DSH',
      'process.publishedSlow': 'DSH reported the publish step, but the edition has not appeared yet. Check the conversation.',
      'index.footer': 'Papers are stored locally in your DSH home. Nothing here is added to a conversation.',
      'reader.back': 'All papers',
      'reader.bilingual': 'Bilingual edition',
      'reader.guide': 'Click any sentence to pair it. Drag across sentences to compare a span.',
      'reader.contents': 'Contents',
      'reader.original': 'Original',
      'reader.originalShort': 'EN',
      'reader.translation': 'Translation',
      'reader.translationShort': '中文',
      'reader.clear': 'Clear highlight',
      'reader.refresh': 'Refresh paper',
      'reader.sample': 'Sample excerpt',
      'reader.untranslatedFigure': 'Original figure · not translated',
      'reader.untranslatedTable': 'Original table · not translated',
      'reader.untranslatedEquation': 'Original equation · not translated',
      'reader.figure': 'Figure',
      'reader.table': 'Table',
      'reader.equation': 'Equation',
      'reader.missingFigure': 'The figure image was not included. Read the original PDF for the artwork.',
      'reader.openSource': 'Open source',
      'reader.pdfEdition': 'PDF edition',
      'reader.translating': 'Translating…',
      'reader.draftProgress': '{translated}/{total} translated',
      'reader.draftNote': 'This edition is still translating; the rest updates automatically.',
      'reader.originalPdf': 'Original PDF',
      'reader.pdfGuide': 'Click a Chinese sentence or a sentence region in the PDF to pair them. Figures, tables, and equations stay in the original PDF; click a figure or table area to highlight its translated caption. Use the reader controls to zoom, pan, and navigate.',
      'reader.pdfOpen': 'Open PDF',
      'reader.pdfPageLabel': 'PDF page {page}',
      'reader.pdfPageShort': 'p. {page}',
      'reader.pdfSentence': 'Sentence region on page {page}',
      'reader.pdfUnmapped': 'No sentence regions were mapped to this PDF. Check the source text, then republish.',
      'reader.pdfPrevPage': 'Previous page',
      'reader.pdfNextPage': 'Next page',
      'reader.pdfPageInput': 'Page number',
      'reader.pdfZoomOut': 'Zoom out',
      'reader.pdfZoomIn': 'Zoom in',
      'reader.pdfFitWidth': 'Fit width',
      'reader.pdfPanMode': 'Pan mode',
      'reader.pdfColumnFocus': 'Focus one column',
      'reader.pdfFocusColumn': 'One column',
      'reader.pdfTwoColumns': 'Two columns',
      'reader.pdfZoomRelative': 'Fit width is 100%',
      'reader.pdfControls': 'PDF controls',
      'reader.untranslatedTitle': 'Figures & tables index',
      'reader.untranslatedBody': 'Captions are translated in the article. The original figures and tables stay in the PDF on the right; select a placeholder or index entry to open its page.',
      'reader.untranslatedTitleSource': 'Figures & tables',
      'reader.untranslatedBodySource': 'Figures and tables stay in the original PDF on the right. Select a placeholder, an index entry, or a figure/table area to open and highlight it.',
      'reader.figureLabel': 'Figure {number}',
      'reader.tableLabel': 'Table {number}',
      'reader.mediaJump': 'Open PDF page {page}',
      'reader.selected': '{count} highlighted',
      'reader.loading': 'Loading the edition…',
      'reader.end': 'End of edition',
      'reader.backTop': 'Back to top',
      'reader.errorTitle': 'The reading room could not open.',
      'reader.errorBody': 'The Host did not return a readable paper. Retry, or check that the Paper Reader route is running.',
      'reader.libraryErrorTitle': 'The library could not be opened.',
      'reader.libraryError': 'The library is temporarily unavailable.',
      'reader.retry': 'Retry',
      'reader.loadingLibrary': 'Loading the library…',
      'reader.noTitle': 'Untitled paper',
      'ask.copy': 'Copy',
      'ask.copyFailed': 'Copy failed',
      'ask.ask': 'Ask DSH',
      'ask.title': 'Ask about this passage',
      'ask.sourceCount': '{count} source sentence(s)',
      'ask.mediaCount': '{count} figure(s)/table(s)',
      'ask.popPlaceholder': 'Ask DSH about this passage…',
      'ask.send': 'Ask',
      'ask.waiting': 'DSH is reading the selected source and figures…',
      'ask.queued': 'Queued behind the current DSH turn…',
      'ask.answer': 'Answer',
      'ask.empty': 'DSH returned no text answer.',
      'ask.timeout': 'DSH did not answer in time. You can ask again.',
      'ask.error': 'Could not ask DSH: {message}',
      'ask.noSession': 'No active DSH conversation was found. Return to the conversation once, then try again.',
      'ask.copied': 'Copied to clipboard',
      'ask.enter': 'Enter to send',
      'ask.close': 'Close',
      'ask.again': 'Continue asking',
    }

    const zh = {
      panel: '论文阅读',
      brand: '论文阅读',
      'index.eyebrow': '双语论文阅览室',
      'index.title': '论文，左右之间。',
      'index.deck': '原文的每个正文句子都与中文译文逐句并置；图表与公式保持作者原貌。',
      'index.chip': '逐句对照',
      'index.library': '书架',
      'index.paperOne': '篇论文',
      'index.paperMany': '篇论文',
      'index.pairOne': '句对照',
      'index.pairMany': '句对照',
      'index.sectionOne': '节',
      'index.sectionMany': '节',
      'index.refresh': '刷新书架',
      'index.featured': '本期选读',
      'index.sample': '示例',
      'index.open': '开始对照阅读',
      'index.translating': '翻译中 {percent}%',
      'index.delete': '删除论文',
      'index.deleteTitle': '删除这篇论文？',
      'index.deleteBody': '这会从本地论文库中删除该论文及其 PDF 资源，操作无法撤销。',
      'index.deleteConfirm': '删除',
      'index.deleteCancel': '取消',
      'index.deleteError': '删除失败：{message}',
      'index.emptyEyebrow': '还没有论文',
      'index.emptyTitle': '书架还是空的。',
      'index.emptyBody': '把 PDF 拖到页面任意位置。DSH 会自动提取正文、逐句翻译，并在这里打开完成的对照版。',
      'index.emptyHint': '发布后打开“论文阅读”，最新版本会排在最前。',
      'index.emptyCommand': '读这篇论文：paper.pdf',
      'upload.title': '添加论文',
      'upload.body': '把 PDF 拖到页面任意位置，或选择一个文件。DSH 会自动开始读取和翻译，并在此页面显示进度。',
      'upload.button': '选择 PDF',
      'upload.drop': '松开以上传 PDF',
      'upload.dropHint': '在页面任意位置松开即可。',
      'upload.uploading': '正在上传…',
      'upload.saved': '上传完成，正在启动 DSH…',
      'upload.path': '已保存到 {path}',
      'upload.prompt': '处理刚上传的 PDF',
      'upload.invalid': '请选择 PDF 文件。',
      'upload.tooLarge': 'PDF 不能超过 80 MiB。',
      'upload.error': '上传失败：{message}',
      'upload.timeout': '上传超时，请检查连接后重试。',
      'upload.hint': '文件只保存在本机。',
      'process.title': '正在准备你的论文',
      'process.subtitle': 'DSH 正在读取原始 PDF 并生成逐句对照版。处理期间请保持此页面打开。',
      'process.uploaded': '上传完成',
      'process.starting': '正在启动 DSH',
      'process.reading': '读取原始 PDF',
      'process.translating': '逐句翻译',
      'process.publishing': '生成 PDF 对照版',
      'process.ready': '完成，正在打开阅读界面…',
      'process.waiting': '等待 DSH 开始…',
      'process.file': '源 PDF',
      'process.back': '返回书架',
      'process.failed': '处理未完成',
      'process.backgroundNote': '本次任务在独立导入会话中运行。你可以返回 DSH 继续别的工作，任务会在后台继续。',
      'process.sessionUnavailable': '独立导入会话不可用。请先打开一次对话，然后重新上传这个 PDF。',
      'process.sessionCreateFailed': '独立导入会话创建失败。',
      'process.sessionCreateTimeout': 'DSH 未能在规定时间内创建导入会话。请检查浏览器连接，刷新页面后重试。',
      'process.sessionOpenTimeout': '导入会话已创建，但未能在规定时间内打开。请刷新页面并检查会话列表。',
      'process.elapsed': '已用 {time}',
      'process.timeout': '15 分钟内没有生成论文。请检查对话中的处理结果，或重新上传。',
      'process.retryHint': '你可以在对话中重试，或换一个 PDF 重新上传。',
      'process.live': '导入会话',
      'process.liveBadge': '实时',
      'process.liveDone': '已结束',
      'process.feedWaiting': '等待第一步…',
      'process.think': '思考',
      'process.thinkLive': '思考中…',
      'process.toolRunning': '运行中',
      'process.toolDone': '完成',
      'process.toolFailed': '失败',
      'process.arguments': '参数',
      'process.result': '结果',
      'process.reply': '回复',
      'process.truncated': '… 已截断（共 {total} 字符）',
      'process.translatingShort': '翻译中…',
      'process.approvalAsked': '等待批准运行 {tool}。',
      'process.approvalAllowed': '已批准运行 {tool}。',
      'process.approvalRejected': '{tool} 的批准被拒绝。',
      'process.approvalCancelled': '{tool} 的批准请求已撤回。',
      'process.approvalUnavailable': '{tool} 没有可用的批准应答者。',
      'process.retryCount': '第 {retry}/{max} 次重试，{delay} 秒后：{reason}',
      'process.retrySimple': '第 {retry} 次重试，{delay} 秒后：{reason}',
      'process.retryStarted': '正在重试（{retry}/{max}）。',
      'process.stopped': '本轮在完成前停止。',
      'process.stoppedHint': '导入会话在发布前停止。请检查对话或重新上传。',
      'process.blocked': '本轮被阻止。',
      'process.maxTokens': '该步骤达到输出上限，本轮可能继续。',
      'process.duration': '{time} 秒',
      'process.toolFallback': '工具',
      'overlay.back': '返回 DSH',
      'process.publishedSlow': 'DSH 已进入发布阶段，但论文尚未出现在书架中。请检查对话。',
      'index.footer': '论文保存在本地 DSH 数据目录中，不会写入会话记录。',
      'reader.back': '全部论文',
      'reader.bilingual': '双语版',
      'reader.guide': '点击任意一句即可对照；拖选一段文字可比较多句。',
      'reader.contents': '目录',
      'reader.original': '原文',
      'reader.originalShort': 'EN',
      'reader.translation': '译文',
      'reader.translationShort': '中文',
      'reader.clear': '清除高亮',
      'reader.refresh': '刷新论文',
      'reader.sample': '示例节选',
      'reader.untranslatedFigure': '原始图表 · 未翻译',
      'reader.untranslatedTable': '原始表格 · 未翻译',
      'reader.untranslatedEquation': '原始公式 · 未翻译',
      'reader.figure': '图',
      'reader.table': '表',
      'reader.equation': '公式',
      'reader.missingFigure': '此图未随论文提取，请查看原始 PDF 中的图像。',
      'reader.openSource': '打开原文',
      'reader.pdfEdition': 'PDF 对照',
      'reader.translating': '翻译中…',
      'reader.draftProgress': '已翻译 {translated}/{total}',
      'reader.draftNote': '本论文仍在翻译，后续内容会自动更新，无需刷新。',
      'reader.originalPdf': '原始 PDF',
      'reader.pdfGuide': '点击左侧中文句子或 PDF 中的句子区域即可对照；图表、表格与公式保留原文。点击 PDF 中的图表区域可高亮左侧说明；右侧阅读器可缩放、拖拽平移和翻页。',
      'reader.pdfOpen': '打开 PDF',
      'reader.pdfPageLabel': 'PDF 第 {page} 页',
      'reader.pdfPageShort': '第 {page} 页',
      'reader.pdfSentence': '第 {page} 页的句子区域',
      'reader.pdfUnmapped': '这篇论文还没有映射到 PDF 句子区域。请检查原文后重新发布。',
      'reader.pdfPrevPage': '上一页',
      'reader.pdfNextPage': '下一页',
      'reader.pdfPageInput': '页码',
      'reader.pdfZoomOut': '缩小',
      'reader.pdfZoomIn': '放大',
      'reader.pdfFitWidth': '适应宽度',
      'reader.pdfPanMode': '拖拽平移',
      'reader.pdfColumnFocus': '单栏聚焦',
      'reader.pdfFocusColumn': '单栏',
      'reader.pdfTwoColumns': '双栏',
      'reader.pdfZoomRelative': '适应宽度为 100%',
      'reader.pdfControls': 'PDF 控制',
      'reader.untranslatedTitle': '图表与表格索引',
      'reader.untranslatedBody': '图表标题已在译文中翻译；原始图表与公式仍保留在右侧 PDF 中。点击正文中的占位条目或下方索引即可跳到对应页。',
      'reader.untranslatedTitleSource': '图表与表格',
      'reader.untranslatedBodySource': '图表保留在右侧 PDF 原文中，未翻译。点击正文中的占位条目、下方索引或 PDF 中的图表区域即可跳转并互相高亮。',
      'reader.figureLabel': '图 {number}',
      'reader.tableLabel': '表 {number}',
      'reader.mediaJump': '打开 PDF 第 {page} 页',
      'reader.selected': '{count} 句已高亮',
      'reader.loading': '正在载入论文…',
      'reader.end': '本篇结束',
      'reader.backTop': '返回顶部',
      'reader.errorTitle': '阅览室暂时打不开。',
      'reader.errorBody': 'Host 没有返回可读的论文。请重试，或检查 Paper Reader 路由是否正在运行。',
      'reader.libraryErrorTitle': '书架暂时打不开。',
      'reader.libraryError': '书架暂时不可用。',
      'reader.retry': '重试',
      'reader.loadingLibrary': '正在载入书架…',
      'reader.noTitle': '未命名论文',
      'ask.copy': '复制',
      'ask.copyFailed': '复制失败',
      'ask.ask': '向 DSH 提问',
      'ask.title': '就这段内容提问',
      'ask.sourceCount': '{count} 句原文',
      'ask.mediaCount': '{count} 个图表',
      'ask.popPlaceholder': '向 DSH 提问这段内容…',
      'ask.send': '提问',
      'ask.waiting': 'DSH 正在阅读选中的原文与图表…',
      'ask.queued': '正在等待当前 DSH 会话完成…',
      'ask.answer': '回答',
      'ask.empty': 'DSH 没有返回文字回答。',
      'ask.timeout': 'DSH 回答超时，请稍后再问。',
      'ask.error': '无法向 DSH 提问：{message}',
      'ask.noSession': '未找到当前 DSH 对话会话，请先回到对话一次后再试。',
      'ask.copied': '已复制到剪贴板',
      'ask.enter': 'Enter 发送',
      'ask.close': '关闭',
      'ask.again': '继续追问',
    }

    const fallbackT = (key, values) => {
      const template = en[key] ?? key
      if (values === undefined) return template
      return template.replace(/\{(\w+)\}/g, (match, name) => (values[name] === undefined ? match : String(values[name])))
    }

    function countWord(t, count, oneKey, manyKey) {
      return t(count === 1 ? oneKey : manyKey)
    }

    function pair(value) {
      if (value !== null && typeof value === 'object') {
        return {
          en: typeof value.en === 'string' ? value.en : '',
          zh: typeof value.zh === 'string' && value.zh !== PENDING_ZH ? value.zh : '',
        }
      }
      return { en: typeof value === 'string' ? value : '', zh: '' }
    }

    function isPendingTranslation(value) {
      return value === PENDING_ZH
    }

    function hasInlineFormatting(value) {
      return typeof value === 'string'
        && /\*\*[^*]+\*\*|\*[^*\n]+\*|__[^_]+__|`[^`]+`|\[[^\]]+\]\([^)]+\)|\$[^$\n]+\$|\$\$[\s\S]+\$\$|\\\([\s\S]+\\\)|\\\[[\s\S]+\\\]|\\begin\{/.test(value)
    }

    /** Minimal inline Markdown fallback when the Host primitive is unavailable. */
    function inlineFormattingFallback(text) {
      const parts = []
      const pattern = /(\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|`[^`]+`)/g
      let last = 0
      let match
      let key = 0
      while ((match = pattern.exec(text)) !== null) {
        if (match.index > last) parts.push(text.slice(last, match.index))
        const token = match[0]
        if (token.startsWith('**') || token.startsWith('__')) {
          parts.push(h('strong', { key: key++ }, token.slice(2, -2)))
        } else if (token.startsWith('`')) {
          parts.push(h('code', { key: key++ }, token.slice(1, -1)))
        } else {
          parts.push(h('em', { key: key++ }, token.slice(1, -1)))
        }
        last = pattern.lastIndex
      }
      if (last < text.length) parts.push(text.slice(last))
      return parts
    }

    /**
     * Render a sentence/equation with the Host's Markdown + math renderer.
     * The outer element stays inline so sentence click, focus, and selection
     * semantics are preserved; CSS turns the renderer's block wrapper inline.
     */
    function RichText({ text }) {
      if (typeof text !== 'string' || text === '') return null
      if (!hasInlineFormatting(text)) return text
      if (MarkdownText === undefined) return inlineFormattingFallback(text)
      return h('span', { className: 'dpr-rich' }, h(MarkdownText, { text, labels: MARKDOWN_LABELS }))
    }

    const EMPTY_SET = new Set()
    const EMPTY_LIST = Object.freeze([])

    /** sentence id -> first normalized PDF source region */
    function buildSourceMap(paper) {
      const map = new Map()
      for (const section of paper?.sections ?? []) {
        for (const block of section.blocks ?? []) {
          if (block.kind !== 'paragraph') continue
          for (const sentence of block.sentences) {
            if (Array.isArray(sentence.source) && sentence.source.length > 0) {
              map.set(sentence.id, sentence.source[0])
            }
          }
        }
      }
      return map
    }

    function sameSet(left, right) {
      if (left === right) return true
      if (left.size !== right.size) return false
      for (const value of left) {
        if (!right.has(value)) return false
      }
      return true
    }

    function paperTitlePair(paper) {
      const title = pair(paper?.title)
      return title.en === '' ? { en: fallbackT('reader.noTitle'), zh: '' } : title
    }

    function authorsText(authors, short = false) {
      if (!Array.isArray(authors)) return ''
      const clean = authors.filter((author) => typeof author === 'string' && author.trim() !== '')
      if (clean.length === 0) return ''
      if (!short || clean.length <= 3) return clean.join(' · ')
      return `${clean.slice(0, 3).join(' · ')} et al.`
    }

    function metaText(paper) {
      return [paper?.venue, paper?.year].filter((value) => value !== undefined && value !== null && String(value).trim() !== '').map(String).join(' · ')
    }

    function sentenceCount(paper) {
      if (Number.isInteger(paper?.sentenceCount)) return paper.sentenceCount
      let count = 0
      for (const section of paper?.sections ?? []) {
        for (const block of section?.blocks ?? []) {
          if (block?.kind === 'paragraph' && Array.isArray(block.sentences)) count += block.sentences.length
        }
      }
      return count
    }

    function sectionCount(paper) {
      if (Number.isInteger(paper?.sections)) return paper.sections
      return Array.isArray(paper?.sections) ? paper.sections.length : 0
    }

    function resolveSessionId(sessions) {
      try {
        const state = sessions.list.getSnapshot()
        if (activeSessionId !== null && state.byId[activeSessionId] !== undefined) return activeSessionId
        activeSessionId = null
        const rows = state.ids
          .map((id) => state.byId[id])
          .filter((row) => row !== undefined && row.parentId === undefined)
          .sort((left, right) => right.updatedAt - left.updatedAt)
        const live = rows.find((row) => Object.values(row.retainedBy ?? {}).some((count) => count > 0))
        return live?.id ?? rows[0]?.id
      } catch {
        return undefined
      }
    }

    const IMPORT_SESSION_TIMEOUT_MS = 20000

    /** Reject after `ms` when `promise` has not settled, without leaking the timer. */
    function withTimeout(promise, ms, message) {
      let timer
      let timedOut = false
      const timeout = new Promise((_, reject) => {
        timer = window.setTimeout(() => {
          timedOut = true
          reject(new Error(message))
        }, ms)
      })
      return Promise.race([promise, timeout]).finally(() => window.clearTimeout(timer))
        .catch((error) => {
          if (timedOut && error !== null && typeof error === 'object') error.paperReaderTimedOut = true
          throw error
        })
    }

    // `uiWorkspace.startSession()` only opens an unsent draft: current DSH does
    // not put a Host Session in `sessions.list` until a prompt is sent, so the
    // old polling loop waited forever and the import never started. Create the
    // dedicated conversation through the Session controller, and reuse the
    // caller's conversation only as a compatibility fallback on older Hosts.
    async function createImportSession(sessions, previousId, t) {
      if (sessions === undefined) throw new Error(t('process.sessionUnavailable'))
      if (typeof sessions.create !== 'function') {
        if (previousId !== undefined) return previousId
        throw new Error(t('process.sessionUnavailable'))
      }
      let cwd
      try {
        const row = previousId === undefined ? undefined : sessions.list.getSnapshot().byId[previousId]
        if (typeof row?.cwd === 'string' && row.cwd.trim() !== '') cwd = row.cwd
      } catch {
        // An unloaded catalog row is not fatal; the Host default cwd applies.
      }
      try {
        return await withTimeout(
          sessions.create(cwd === undefined ? {} : { cwd }),
          IMPORT_SESSION_TIMEOUT_MS,
          t('process.sessionCreateTimeout'),
        )
      } catch (error) {
        if (error !== null && typeof error === 'object' && error.paperReaderTimedOut === true) throw error
        const detail = error instanceof Error && error.message !== '' ? ` ${error.message}` : ''
        throw new Error(`${t('process.sessionCreateFailed')}${detail}`)
      }
    }

    function highestEventSeq(entries) {
      let seq = 0
      for (const entry of entries) {
        if (entry.type !== 'event') continue
        if (Number.isFinite(entry.event.seq)) seq = Math.max(seq, entry.event.seq)
      }
      return seq
    }

    function processingPrompt(path) {
      return `请使用 paper-reader 技能，处理我刚上传的 PDF：${path}\n\n这是 Paper Reader 的自动导入任务。请自动完成，不要询问确认：提取 PDF、逐句翻译、保留原始 PDF 页面，并用 paper_reader_publish 发布 PDF 对照版。图表、表格和公式保持原样，不要翻译。发布后请检查 paper_reader_publish 返回的 unmapped。如果有未映射的正文句子，先修复并重新发布，直到正文未映射为 0；确实无法连续映射的跨页句子，请在该分页处拆成相邻的两句再发布，让 Host 分别映射。完成后简要报告标题和映射数量。`
    }

    function assetUrl(paperId, name, version) {
      const base = `${API}/asset/${encodeURIComponent(paperId)}/${encodeURIComponent(name)}`
      return typeof version === 'string' && version !== '' ? `${base}?v=${encodeURIComponent(version)}` : base
    }

    function scrollBehavior() {
      return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'auto'
        : 'smooth'
    }

    function isAbort(error) {
      return error !== null && typeof error === 'object' && error.name === 'AbortError'
    }

    async function getJson(path, signal) {
      const response = await fetch(path, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { accept: 'application/json' },
        signal,
      })
      if (!response.ok) {
        let detail = ''
        try {
          const payload = await response.json()
          if (payload !== null && typeof payload === 'object' && typeof payload.error === 'string') detail = `: ${payload.error}`
        } catch {
          // The status is still useful when the body is not JSON.
        }
        throw new Error(`HTTP ${response.status}${detail}`)
      }
      return response.json()
    }

    function filled(value) {
      return typeof value === 'string' && value.trim() !== ''
    }

    function localizedPair(value) {
      return value !== null && typeof value === 'object' && filled(value.en) && filled(value.zh)
    }

    function sentenceShape(value) {
      return value !== null && typeof value === 'object'
        && filled(value.id) && filled(value.en) && filled(value.zh)
        && (value.source === undefined || (
          Array.isArray(value.source) && value.source.every((entry) => (
            entry !== null && typeof entry === 'object'
            && Number.isInteger(entry.page) && entry.page > 0
            && Array.isArray(entry.rects) && entry.rects.every((rect) => (
              rect !== null && typeof rect === 'object'
              && Number.isFinite(rect.x) && Number.isFinite(rect.y)
              && Number.isFinite(rect.w) && Number.isFinite(rect.h)
            ))
          ))
        ))
    }

    function paperBlockShape(block) {
      if (block === null || typeof block !== 'object') return false
      if (block.kind === 'paragraph') {
        return Array.isArray(block.sentences) && block.sentences.length > 0 && block.sentences.every(sentenceShape)
      }
      if (block.kind === 'figure') return filled(block.label)
      if (block.kind === 'table') {
        if (!filled(block.label)) return false
        const hasRows = Array.isArray(block.rows) && block.rows.length > 0
          && block.rows.every((row) => Array.isArray(row) && row.every((cell) => typeof cell === 'string'))
        return hasRows || filled(block.text)
      }
      if (block.kind === 'equation') return filled(block.text)
      return false
    }

    function paperSectionShape(section) {
      return section !== null && typeof section === 'object'
        && filled(section.id)
        && localizedPair(section.heading)
        && Array.isArray(section.blocks) && section.blocks.length > 0
        && section.blocks.every(paperBlockShape)
    }

    function pdfPayloadShape(pdf) {
      return pdf === undefined || (
        pdf !== null && typeof pdf === 'object'
        && filled(pdf.file)
        && Number.isInteger(pdf.pageCount) && pdf.pageCount > 0
        && Array.isArray(pdf.pages) && pdf.pages.length === pdf.pageCount
        && pdf.pages.every((page) => (
          page !== null && typeof page === 'object'
          && Number.isInteger(page.page) && page.page > 0
          && filled(page.image)
        ))
      )
    }

    function paperPayloadShape(paper) {
      return paper !== null && typeof paper === 'object'
        && filled(paper.id)
        && localizedPair(paper.title)
        && pdfPayloadShape(paper.pdf)
        && Array.isArray(paper.sections) && paper.sections.length > 0
        && paper.sections.every(paperSectionShape)
    }

    function libraryEntryShape(paper) {
      return paper !== null && typeof paper === 'object' && filled(paper.id) && localizedPair(paper.title)
    }

    function paperFromPayload(payload) {
      if (!paperPayloadShape(payload)) throw new Error('The paper response was malformed.')
      return payload
    }

    function scrollIntoView(id) {
      const target = document.getElementById(id)
      if (target === null) return
      const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
      target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
    }

    function onCardKey(event, action) {
      if (event.key !== 'Enter' && event.key !== ' ') return
      event.preventDefault()
      action()
    }

    function Mark({ size = 26 }) {
      return h('svg', { width: size, height: size, viewBox: '0 0 36 36', fill: 'none', 'aria-hidden': true },
        h('rect', { x: 6.5, y: 7, width: 11, height: 22, rx: 2, stroke: 'currentColor', strokeWidth: 1.7, fill: 'currentColor', fillOpacity: 0.08 }),
        h('rect', { x: 18.5, y: 7, width: 11, height: 22, rx: 2, fill: 'currentColor', fillOpacity: 0.9 }),
        h('path', { d: 'M10 12H14M10 16H14M10 20H13', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }),
        h('path', { d: 'M22 12H26M22 16H26M22 20H25', stroke: 'var(--dsw-alias-bg-base)', strokeWidth: 1.5, strokeLinecap: 'round' }),
        h('path', { d: 'M18 11.5V24.5', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round', strokeDasharray: '1.5 2.5', opacity: 0.4 }),
        h('path', { d: 'M14.5 27.5L18 24L21.5 27.5', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' }),
      )
    }

    function BackIcon() {
      return h('svg', { width: 16, height: 16, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M12.5 4.5L7 10L12.5 15.5', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' }),
      )
    }

    function RefreshIcon({ spinning = false }) {
      return h('svg', { className: spinning ? 'dpr-spin' : undefined, width: 15, height: 15, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M16.2 8.3A6.4 6.4 0 1 0 16 12.4', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }),
        h('path', { d: 'M16.4 4.5V8.2H12.7', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' }),
      )
    }

    function ArrowIcon() {
      return h('svg', { width: 17, height: 17, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M4.5 10H15.5M11 5.5L15.5 10L11 14.5', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' }),
      )
    }

    function CopyIcon() {
      return h('svg', { width: 15, height: 15, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true },
        h('rect', { x: 7, y: 7, width: 9, height: 9, rx: 2, stroke: 'currentColor', strokeWidth: 1.4 }),
        h('path', { d: 'M13 7V5.5A1.5 1.5 0 0 0 11.5 4H5.5A1.5 1.5 0 0 0 4 5.5V13A1.5 1.5 0 0 0 5.5 14.5H7', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }),
      )
    }

    function SendIcon() {
      return h('svg', { width: 15, height: 15, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M10 16V4M5.5 8.5L10 4L14.5 8.5', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' }),
      )
    }

    function TrashIcon() {
      return h('svg', { width: 14, height: 14, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M4.5 6H15.5M8 3.8H12M6.2 6L7 16H13L13.8 6M8.6 9V13M11.4 9V13', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' }),
      )
    }

    function AskIcon() {
      return h('svg', { width: 15, height: 15, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M4 4.8A1.8 1.8 0 0 1 5.8 3H14.2A1.8 1.8 0 0 1 16 4.8V11a1.8 1.8 0 0 1-1.8 1.8H9L5.5 16v-3.2H5.8A1.8 1.8 0 0 1 4 11V4.8Z', stroke: 'currentColor', strokeWidth: 1.4, strokeLinejoin: 'round' }),
        h('path', { d: 'M8 7.1A1.5 1.5 0 0 1 9.5 5.8c.9 0 1.5.5 1.5 1.3 0 1.3-1.8 1.4-1.8 2.6', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round' }),
        h('circle', { cx: 9.2, cy: 11.1, r: 0.7, fill: 'currentColor' }),
      )
    }

    function ChevronIcon({ direction = 'right' }) {
      return h('svg', { width: 14, height: 14, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true },
        h('path', {
          d: direction === 'left' ? 'M12.5 4.5L7 10L12.5 15.5' : 'M7.5 4.5L13 10L7.5 15.5',
          stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round',
        }),
      )
    }

    function PlusIcon() {
      return h('svg', { width: 14, height: 14, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M10 4V16M4 10H16', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }),
      )
    }

    function MinusIcon() {
      return h('svg', { width: 14, height: 14, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M4 10H16', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }),
      )
    }

    function FitIcon() {
      return h('svg', { width: 14, height: 14, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M7 3.5H3.5V7M13 3.5H16.5V7M7 16.5H3.5V13M13 16.5H16.5V13', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' }),
        h('path', { d: 'M8 10H12', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }),
      )
    }

    function PanIcon() {
      return h('svg', { width: 15, height: 15, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M10 3.5V16.5M3.5 10H16.5M10 3.5L7.8 5.7M10 3.5L12.2 5.7M10 16.5L7.8 14.3M10 16.5L12.2 14.3M3.5 10L5.7 7.8M3.5 10L5.7 12.2M16.5 10L14.3 7.8M16.5 10L14.3 12.2', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' }),
      )
    }

    function GuideIcon() {
      return h('svg', { width: 15, height: 15, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M6 3.5H11.5L15 7V16.5H6V3.5Z', stroke: 'currentColor', strokeWidth: 1.4, strokeLinejoin: 'round' }),
        h('path', { d: 'M11.5 3.5V7H15M8.5 10H12M8.5 12.7H11.2', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' }),
      )
    }

    function FigureIcon() {
      return h('svg', { width: 28, height: 28, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
        h('rect', { x: 3.5, y: 4.5, width: 17, height: 15, rx: 2, stroke: 'currentColor', strokeWidth: 1.5 }),
        h('circle', { cx: 9, cy: 9.5, r: 1.5, stroke: 'currentColor', strokeWidth: 1.3 }),
        h('path', { d: 'M5.5 17L10 12.5L13 15.5L16 12L18.5 14.5', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' }),
      )
    }

    function UploadIcon() {
      return h('svg', { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M12 15V4M8 8L12 4L16 8', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' }),
        h('path', { d: 'M5 14V19H19V14', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' }),
      )
    }

    function Motif({ large = false }) {
      const rows = [
        { en: '88%', zh: '68%', active: false },
        { en: '66%', zh: '82%', active: true },
        { en: '78%', zh: '56%', active: false },
        { en: '54%', zh: '74%', active: false },
        { en: '72%', zh: '48%', active: false },
      ]
      return h('div', { className: large ? 'dpr-motif dpr-motifLarge' : 'dpr-motif', 'aria-hidden': true },
        h('div', { className: 'dpr-motifHead' }, h('span', null, 'EN'), h('span', null, '中文')),
        rows.map((row, index) => h('div', { key: index, className: row.active ? 'dpr-motifRow isActive' : 'dpr-motifRow' },
          h('span', { className: 'dpr-motifBar', style: { width: row.en } }),
          h('span', { className: 'dpr-motifDot' }),
          h('span', { className: 'dpr-motifBar dpr-motifBarZh', style: { width: row.zh } }),
        )),
      )
    }

    function Masthead({ t, onRefresh, refreshing, onClose }) {
      return h('header', { className: 'dpr-masthead' },
        h('div', { className: 'dpr-mastheadLeading' },
          onClose !== undefined && h('button', { type: 'button', className: 'dpr-closeButton', onClick: onClose }, h(BackIcon), h('span', null, t('overlay.back'))),
          h('div', { className: 'dpr-wordmark' }, h(Mark, { size: 27 }), h('span', null, t('brand'))),
        ),
        h('div', { className: 'dpr-mastActions' },
          h('span', { className: 'dpr-chip' }, h('span', { className: 'dpr-chipDot' }), t('index.chip')),
          onRefresh !== undefined && h('button', {
            type: 'button',
            className: 'dpr-iconButton',
            'aria-label': t('index.refresh'),
            title: t('index.refresh'),
            disabled: refreshing,
            onClick: onRefresh,
          }, h(RefreshIcon, { spinning: refreshing })),
        ),
      )
    }

    function UploadCard({ t, onUploaded }) {
      const [state, setState] = useState({ status: 'idle' })
      const [dragging, setDragging] = useState(false)
      const inputRef = useRef(null)
      const sectionRef = useRef(null)
      const choose = () => inputRef.current?.click()
      const upload = useCallback(async (file) => {
        if (!(file instanceof File) || !file.name.toLowerCase().endsWith('.pdf')) {
          setState({ status: 'error', message: t('upload.invalid') })
          return
        }
        if (file.size > 80 * 1024 * 1024) {
          setState({ status: 'error', message: t('upload.tooLarge') })
          return
        }
        sectionRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: 'center' })
        setState({ status: 'uploading' })
        const controller = new AbortController()
        const timeout = window.setTimeout(() => controller.abort(), 120000)
        try {
          const response = await fetch(`${API}/upload`, {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
              'content-type': 'application/pdf',
              'x-paper-reader-filename': encodeURIComponent(file.name),
            },
            body: file,
            signal: controller.signal,
          })
          let payload
          try {
            payload = await response.json()
          } catch {
            payload = undefined
          }
          if (!response.ok) {
            throw new Error(payload?.error ?? `HTTP ${response.status}`)
          }
          setState({
            status: 'saved',
            path: typeof payload?.path === 'string' ? payload.path : '',
            name: typeof payload?.name === 'string' ? payload.name : file.name,
          })
          if (typeof onUploaded === 'function') {
            onUploaded({
              path: payload?.path,
              inboxDir: payload?.inboxDir,
              name: payload?.name ?? file.name,
            })
          }
        } catch (error) {
          const message = error?.name === 'AbortError'
            ? t('upload.timeout')
            : error instanceof Error ? error.message : String(error)
          setState({ status: 'error', message })
        } finally {
          window.clearTimeout(timeout)
        }
      }, [onUploaded, t])

      useEffect(() => {
        const hasFiles = (event) => {
          const transfer = event.dataTransfer
          if (transfer === null || transfer === undefined) return false
          if (Array.from(transfer.types ?? []).includes('Files')) return true
          return Array.from(transfer.items ?? []).some((item) => item.kind === 'file')
        }
        const firstFile = (transfer) => {
          const files = Array.from(transfer?.files ?? [])
          if (files.length === 0) {
            for (const item of Array.from(transfer?.items ?? [])) {
              const file = item.kind === 'file' ? item.getAsFile() : null
              if (file !== null) files.push(file)
            }
          }
          return files.find((file) => file.name.toLowerCase().endsWith('.pdf')) ?? files[0]
        }
        const onDragOver = (event) => {
          if (!hasFiles(event)) return
          event.preventDefault()
          if (event.dataTransfer !== null) event.dataTransfer.dropEffect = 'copy'
          setDragging(true)
        }
        const onDragLeave = (event) => {
          // relatedTarget is null only when the pointer leaves the document.
          if (event.relatedTarget === null) setDragging(false)
        }
        const onDrop = (event) => {
          if (!hasFiles(event)) return
          event.preventDefault()
          setDragging(false)
          const file = firstFile(event.dataTransfer)
          if (file !== undefined) void upload(file)
        }
        const onDragEnd = () => setDragging(false)
        // Capture phase: a drop anywhere in the app should reach the library
        // even if an intermediate layer stops propagation.
        window.addEventListener('dragover', onDragOver, true)
        window.addEventListener('dragleave', onDragLeave, true)
        window.addEventListener('drop', onDrop, true)
        window.addEventListener('dragend', onDragEnd, true)
        return () => {
          window.removeEventListener('dragover', onDragOver, true)
          window.removeEventListener('dragleave', onDragLeave, true)
          window.removeEventListener('drop', onDrop, true)
          window.removeEventListener('dragend', onDragEnd, true)
        }
      }, [upload])

      const onFileChange = (event) => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (file !== undefined) void upload(file)
      }
      return h('section', {
        ref: sectionRef,
        className: dragging ? 'dpr-upload isDragging' : 'dpr-upload',
        'aria-label': t('upload.title'),
        'data-client': 'drop-v2',
      },
        dragging && h('div', { className: 'dpr-dropOverlay', 'aria-hidden': true },
          h('div', { className: 'dpr-dropOverlayCard' },
            h('span', { className: 'dpr-dropOverlayIcon' }, h(UploadIcon)),
            h('strong', null, t('upload.drop')),
            h('span', null, t('upload.dropHint')),
          ),
        ),
        h('div', { className: 'dpr-uploadLead' }, h(UploadIcon)),
        h('div', { className: 'dpr-uploadBody' },
          h('h2', { className: 'dpr-uploadTitle' }, t('upload.title')),
          h('p', { className: 'dpr-uploadText' },
            state.status === 'saved'
              ? t('upload.saved')
              : state.status === 'uploading'
                ? t('upload.uploading')
                : state.status === 'error'
                  ? t('upload.error', { message: state.message })
                  : t('upload.body'),
          ),
          state.status === 'saved' && h(React.Fragment, null,
            state.path !== '' && h('div', { className: 'dpr-uploadPath' }, t('upload.path', { path: state.path })),
            h('div', { className: 'dpr-uploadPrompt' }, t('upload.prompt')),
          ),
          state.status === 'error' && h('p', { className: 'dpr-uploadHint' }, t('upload.hint')),
        ),
        h('div', { className: 'dpr-uploadActions' },
          h('label', {
            className: 'dpr-button',
            role: 'button',
            tabIndex: state.status === 'uploading' ? -1 : 0,
            'data-disabled': state.status === 'uploading' ? 'true' : undefined,
            'aria-disabled': state.status === 'uploading' ? 'true' : undefined,
            onKeyDown: (event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return
              event.preventDefault()
              choose()
            },
          },
            t('upload.button'),
            h('input', {
              ref: inputRef,
              className: 'dpr-fileInput',
              type: 'file',
              accept: '.pdf,application/pdf',
              disabled: state.status === 'uploading',
              onChange: onFileChange,
            }),
          ),
        ),
      )
    }

    function LibrarySkeleton({ t, onClose }) {
      return h('div', { className: 'dpr-shell' },
        h(Masthead, { t, onRefresh: undefined, refreshing: false, onClose }),
        h('div', { className: 'dpr-loadingShell', 'aria-busy': 'true' },
          h('span', { className: 'dpr-srOnly' }, t('reader.loadingLibrary')),
          h('div', { className: 'dpr-skeleton dpr-skeletonTitle' }),
          h('div', { className: 'dpr-skeleton dpr-skeletonLine dpr-skeletonLineShort' }),
          h('div', { className: 'dpr-skeletonGrid' },
            h('div', { className: 'dpr-skeleton dpr-skeletonCard' }),
            h('div', { className: 'dpr-skeleton dpr-skeletonCard' }),
          ),
        ),
      )
    }

    function ErrorBox({ t, title, body, onRetry, onBack }) {
      return h('div', { className: 'dpr-errorBox', role: 'alert', tabIndex: -1, 'data-dpr-focus': 'error' },
        h('div', { className: 'dpr-errorMark', 'aria-hidden': true }, '!'),
        h('h2', { className: 'dpr-errorTitle' }, title),
        h('p', { className: 'dpr-errorBody' }, body),
        h('div', { className: 'dpr-errorActions' },
          onRetry !== undefined && h('button', { type: 'button', className: 'dpr-button', onClick: onRetry }, h(RefreshIcon), t('reader.retry')),
          onBack !== undefined && h('button', { type: 'button', className: 'dpr-button', onClick: onBack }, h(BackIcon), t('reader.back')),
        ),
      )
    }

    function EmptyState({ t }) {
      return h('div', { className: 'dpr-empty' },
        h('div', { className: 'dpr-emptyArt' }, h(Motif, { large: true })),
        h('div', null,
          h('div', { className: 'dpr-cardEyebrow' }, h('span', { className: 'dpr-brandText' }, t('index.emptyEyebrow'))),
          h('h2', { className: 'dpr-emptyTitle' }, t('index.emptyTitle')),
          h('p', { className: 'dpr-emptyText' }, t('index.emptyBody')),
          h('div', { className: 'dpr-command' }, h('code', null, t('index.emptyCommand'))),
          h('p', { className: 'dpr-emptyHint' }, t('index.emptyHint')),
        ),
      )
    }

    function draftProgress(paper) {
      const translation = paper?.translation
      if (translation?.status !== 'draft') return undefined
      const translated = Number.isInteger(translation.translated) ? translation.translated : 0
      const total = Number.isInteger(translation.total) && translation.total > 0 ? translation.total : 0
      return { translated, total, percent: total > 0 ? Math.round((translated / total) * 100) : 0 }
    }

    function CardMeta({ t, paper }) {
      const meta = metaText(paper)
      const count = sentenceCount(paper)
      const pairWord = countWord(t, count, 'index.pairOne', 'index.pairMany')
      return h('div', { className: 'dpr-cardMeta' },
        meta !== '' && h('span', null, meta),
        h('span', null, `${count} ${pairWord}`),
      )
    }

    function FeatureCard({ t, paper, onOpen, onDelete }) {
      const title = paperTitlePair(paper)
      const preview = pair(paper.preview)
      const authors = authorsText(paper.authors, true)
      const draft = draftProgress(paper)
      const open = () => onOpen(paper.id)
      return h('div', {
        className: 'dpr-feature',
        role: 'button',
        tabIndex: 0,
        'aria-label': `${t('index.open')}: ${title.en}`,
        onClick: open,
        onKeyDown: (event) => onCardKey(event, open),
      },
        onDelete !== undefined && h('button', {
          type: 'button',
          className: 'dpr-deleteButton',
          'aria-label': `${t('index.delete')}: ${title.en}`,
          title: t('index.delete'),
          onClick: (event) => {
            event.stopPropagation()
            onDelete(paper)
          },
          onKeyDown: (event) => event.stopPropagation(),
        }, h(TrashIcon)),
        h('div', { className: 'dpr-featureBody' },
          h('div', { className: 'dpr-cardEyebrow' },
            h('span', { className: 'dpr-brandText' }, t('index.featured')),
            paper.demo === true && h('span', { className: 'dpr-sampleTag' }, t('index.sample')),
            paper.hasPdf === true && h('span', { className: 'dpr-sampleTag dpr-pdfTag' }, t('reader.pdfEdition')),
            draft !== undefined && h('span', { className: 'dpr-draftTag' }, t('index.translating', { percent: draft.percent })),
          ),
          h('h2', { className: 'dpr-featureTitle', lang: 'en' }, title.en),
          title.zh !== '' && h('p', { className: 'dpr-zhTitle', lang: 'zh-CN' }, title.zh),
          preview.en !== '' && h('p', { className: 'dpr-preview', lang: 'en' }, preview.en),
          h('div', { className: 'dpr-cardMeta' },
            authors !== '' && h('span', null, authors),
            metaText(paper) !== '' && h('span', null, metaText(paper)),
            h('span', null, `${sentenceCount(paper)} ${countWord(t, sentenceCount(paper), 'index.pairOne', 'index.pairMany')}`),
          ),
          h('div', { className: 'dpr-cardCta' }, t('index.open'), h(ArrowIcon)),
        ),
        h('div', { className: 'dpr-featureArt' },
          h(Motif, { large: true }),
          h('div', { className: 'dpr-artCaption' },
            h('strong', null, `${sectionCount(paper)} ${countWord(t, sectionCount(paper), 'index.sectionOne', 'index.sectionMany')}`),
            `${sentenceCount(paper)} ${countWord(t, sentenceCount(paper), 'index.pairOne', 'index.pairMany')}`,
          ),
        ),
      )
    }

    function PaperCard({ t, paper, index, onOpen, onDelete }) {
      const title = paperTitlePair(paper)
      const preview = pair(paper.preview)
      const authors = authorsText(paper.authors, true)
      const draft = draftProgress(paper)
      const open = () => onOpen(paper.id)
      return h('div', {
        className: 'dpr-card',
        role: 'button',
        tabIndex: 0,
        'aria-label': `${t('index.open')}: ${title.en}`,
        onClick: open,
        onKeyDown: (event) => onCardKey(event, open),
      },
        onDelete !== undefined && h('button', {
          type: 'button',
          className: 'dpr-deleteButton',
          'aria-label': `${t('index.delete')}: ${title.en}`,
          title: t('index.delete'),
          onClick: (event) => {
            event.stopPropagation()
            onDelete(paper)
          },
          onKeyDown: (event) => event.stopPropagation(),
        }, h(TrashIcon)),
        h('div', { className: 'dpr-cardTop' },
          h('div', null, h(Motif)),
          h('span', { className: 'dpr-cardIndex' }, String(index + 1).padStart(2, '0')),
        ),
        (paper.demo === true || paper.hasPdf === true || draft !== undefined) && h('div', { className: 'dpr-cardEyebrow' },
          paper.demo === true && h('span', { className: 'dpr-sampleTag' }, t('index.sample')),
          paper.hasPdf === true && h('span', { className: 'dpr-sampleTag dpr-pdfTag' }, t('reader.pdfEdition')),
          draft !== undefined && h('span', { className: 'dpr-draftTag' }, t('index.translating', { percent: draft.percent })),
        ),
        h('h3', { className: 'dpr-cardTitle', lang: 'en' }, title.en),
        title.zh !== '' && h('p', { className: 'dpr-zhTitle', lang: 'zh-CN' }, title.zh),
        preview.en !== '' && h('p', { className: 'dpr-preview', lang: 'en' }, preview.en),
        h(CardMeta, { t, paper }),
        authors !== '' && h('div', { className: 'dpr-cardMeta', style: { marginTop: '8px' } }, h('span', null, authors)),
        h('div', { className: 'dpr-cardCta' }, t('index.open'), h(ArrowIcon)),
      )
    }

    function LibraryView({ t, state, onOpen, onRefresh, onUploaded, onClose, onRequestDelete }) {
      const papers = state.papers
      const totalSentences = useMemo(() => papers.reduce((sum, paper) => sum + sentenceCount(paper), 0), [papers])
      const refreshing = state.status === 'loading'
      const showError = state.status === 'error' || state.status === 'stale'
      return h('div', { className: 'dpr-shell' },
        h(Masthead, { t, onRefresh, refreshing, onClose }),
        h('section', { className: 'dpr-indexHero' },
          h('div', { className: 'dpr-indexHeroMain' },
            h('p', { className: 'dpr-eyebrow' }, t('index.eyebrow')),
            h('h1', { className: 'dpr-display', tabIndex: -1, 'data-dpr-focus': 'library-title' }, t('index.title')),
            h('p', { className: 'dpr-deck' }, t('index.deck')),
          ),
          h('aside', { className: 'dpr-statBox', 'aria-label': t('index.library') },
            h('div', { className: 'dpr-stat' },
              h('span', { className: 'dpr-statValue' }, String(papers.length)),
              h('span', { className: 'dpr-statLabel' }, countWord(t, papers.length, 'index.paperOne', 'index.paperMany')),
            ),
            h('div', { className: 'dpr-stat' },
              h('span', { className: 'dpr-statValue' }, String(totalSentences)),
              h('span', { className: 'dpr-statLabel' }, countWord(t, totalSentences, 'index.pairOne', 'index.pairMany')),
            ),
          ),
        ),
        h(UploadCard, { t, onUploaded }),
        showError && h('div', { className: 'dpr-errorBanner', role: 'status' },
          h('span', null, state.error !== undefined ? `${t('reader.libraryError')} ${state.error}` : t('reader.libraryError')),
          h('button', { type: 'button', className: 'dpr-clear', onClick: onRefresh }, t('reader.retry')),
        ),
        papers.length === 0
          ? h(EmptyState, { t })
          : h(React.Fragment, null,
            h('div', { className: 'dpr-sectionBar' },
              h('h2', { className: 'dpr-sectionTitle' }, t('index.library')),
              h('span', { className: 'dpr-count' }, `${papers.length} ${countWord(t, papers.length, 'index.paperOne', 'index.paperMany')} · ${totalSentences} ${countWord(t, totalSentences, 'index.pairOne', 'index.pairMany')}`),
            ),
            h(FeatureCard, { t, paper: papers[0], onOpen, onDelete: onRequestDelete }),
            papers.length > 1 && h('div', { className: 'dpr-cardGrid' },
              papers.slice(1).map((paper, index) => h(PaperCard, { key: paper.id, t, paper, index: index + 1, onOpen, onDelete: onRequestDelete })),
            ),
          ),
        h('footer', { className: 'dpr-footer' },
          h('span', null, t('index.footer')),
          h('span', { className: 'dpr-footerMark', 'aria-hidden': true }, h(Mark, { size: 20 })),
        ),
      )
    }

    const PairRow = memo(function PairRow({
      t, sentence, active, tabbable, onActivate, onFocusSentence,
    }) {
      return h('div', {
        className: 'dpr-pair',
        'data-active': active ? 'true' : 'false',
        'data-dpr-row': 'true',
        role: 'button',
        tabIndex: tabbable ? 0 : -1,
        'aria-label': `${sentence.en} ${sentence.zh}`,
        onFocus: () => onFocusSentence(sentence.id),
        onClick: (event) => {
          if (typeof event.currentTarget.focus === 'function') event.currentTarget.focus()
          onActivate(sentence.id)
        },
        onKeyDown: (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            onActivate(sentence.id)
            return
          }
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
          const article = event.currentTarget.closest('article')
          if (article === null) return
          const rows = Array.from(article.querySelectorAll('[data-dpr-row]'))
          const index = rows.indexOf(event.currentTarget)
          const next = rows[index + (event.key === 'ArrowDown' ? 1 : -1)]
          if (next !== undefined && typeof next.focus === 'function') {
            event.preventDefault()
            next.focus()
          }
        },
      },
        h('div', { className: 'dpr-cell dpr-cellEn' },
          h('span', { className: 'dpr-langTag' }, t('reader.originalShort')),
          h('span', {
            className: 'dpr-sentence',
            lang: 'en',
            'data-sentence-id': sentence.id,
          }, h(RichText, { text: sentence.en })),
        ),
        h('div', { className: 'dpr-cell dpr-cellZh' },
          h('span', { className: 'dpr-langTag' }, t('reader.translationShort')),
          h('span', {
            className: 'dpr-sentence',
            lang: 'zh-CN',
            'data-sentence-id': sentence.id,
          }, isPendingTranslation(sentence.zh) ? t('reader.translating') : h(RichText, { text: sentence.zh })),
        ),
      )
    })

    function FigureBlock({ t, paperId, block, version }) {
      const [failed, setFailed] = useState(false)
      const cacheVersion = typeof version === 'string' && version !== '' ? `?v=${encodeURIComponent(version)}` : ''
      const source = typeof block.asset === 'string' && block.asset !== '' && !failed
        ? `${API}/asset/${encodeURIComponent(paperId)}/${encodeURIComponent(block.asset)}${cacheVersion}`
        : undefined
      const alt = typeof block.alt === 'string' && block.alt !== ''
        ? block.alt
        : (typeof block.caption === 'string' ? block.caption : (block.label ?? t('reader.figure')))
      return h('figure', { className: 'dpr-media' },
        h('div', { className: 'dpr-mediaHead' },
          h('span', { className: 'dpr-mediaLabel' }, typeof block.label === 'string' ? block.label : t('reader.figure')),
          h('span', { className: 'dpr-originalBadge' }, t('reader.untranslatedFigure')),
        ),
        source !== undefined
          ? h('img', {
            className: 'dpr-figureImage',
            src: source,
            alt,
            loading: 'lazy',
            decoding: 'async',
            onError: () => setFailed(true),
          })
          : h('div', { className: 'dpr-figurePlaceholder' },
            h(FigureIcon),
            h('span', null, t('reader.missingFigure')),
          ),
        typeof block.caption === 'string' && block.caption !== '' && h('figcaption', { className: 'dpr-caption', lang: 'en' }, h(RichText, { text: block.caption })),
      )
    }

    function TableBlock({ t, block }) {
      const hasTable = Array.isArray(block.header) || Array.isArray(block.rows)
      return h('div', { className: 'dpr-media' },
        h('div', { className: 'dpr-mediaHead' },
          h('span', { className: 'dpr-mediaLabel' }, typeof block.label === 'string' ? block.label : t('reader.table')),
          h('span', { className: 'dpr-originalBadge' }, t('reader.untranslatedTable')),
        ),
        hasTable && h('div', { className: 'dpr-tableWrap' },
          h('table', { className: 'dpr-table', lang: 'en' },
            Array.isArray(block.header) && block.header.length > 0 && h('thead', null,
              h('tr', null, block.header.map((cell, index) => h('th', { key: index, scope: 'col' }, cell))),
            ),
            Array.isArray(block.rows) && h('tbody', null,
              block.rows.map((row, rowIndex) => h('tr', { key: rowIndex },
                row.map((cell, cellIndex) => h('td', { key: cellIndex }, cell)),
              )),
            ),
          ),
        ),
        typeof block.text === 'string' && block.text !== '' && h('pre', { className: 'dpr-pre', lang: 'en' }, block.text),
        typeof block.caption === 'string' && block.caption !== '' && h('div', { className: 'dpr-caption', lang: 'en' }, h(RichText, { text: block.caption })),
      )
    }

    function EquationBlock({ t, block }) {
      return h('div', { className: 'dpr-media' },
        h('div', { className: 'dpr-mediaHead' },
          h('span', { className: 'dpr-mediaLabel' }, typeof block.label === 'string' ? block.label : t('reader.equation')),
          h('span', { className: 'dpr-originalBadge' }, t('reader.untranslatedEquation')),
        ),
        h('div', { className: 'dpr-equationBody', lang: 'en' }, h(RichText, { text: block.text })),
        typeof block.note === 'string' && block.note !== '' && h('div', { className: 'dpr-equationNote', lang: 'en' }, block.note),
      )
    }

    function PaperSection({ t, paperId, paperVersion, section, activeIds, onActivate, focusId, onFocusSentence }) {
      return h('section', { className: 'dpr-section', id: `dpr-section-${section.id}` },
        h('header', { className: 'dpr-sectionHead' },
          h('h2', { className: 'dpr-sectionHeading', lang: 'en' }, section.heading.en),
          h('h2', {
            className: isPendingTranslation(section.heading.zh) ? 'dpr-sectionHeadingZh dpr-zhPending' : 'dpr-sectionHeadingZh',
            lang: 'zh-CN',
          }, isPendingTranslation(section.heading.zh) ? t('reader.translating') : section.heading.zh),
        ),
        (section.blocks ?? []).map((block, index) => {
          if (block === null || typeof block !== 'object') return null
          if (block.kind === 'paragraph') {
            return h('div', { className: 'dpr-paragraph', key: `p-${index}` },
              (block.sentences ?? []).map((sentence) => h(PairRow, {
                key: sentence.id,
                t,
                sentence,
                active: activeIds.has(sentence.id),
                tabbable: focusId === sentence.id,
                onActivate,
                onFocusSentence,
              })),
            )
          }
          if (block.kind === 'figure') return h(FigureBlock, { key: `f-${index}-${block.asset ?? ''}`, t, paperId, version: paperVersion, block })
          if (block.kind === 'table') return h(TableBlock, { key: `t-${index}`, t, block })
          if (block.kind === 'equation') return h(EquationBlock, { key: `e-${index}`, t, block })
          return null
        }),
      )
    }

    function assistantText(message) {
      const content = message?.content
      if (typeof content === 'string') return content.trim()
      if (!Array.isArray(content)) return ''
      return content
        .filter((block) => block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string')
        .map((block) => block.text)
        .join('\n')
        .trim()
    }

    function buildAskPrompt(paper, context, question, marker) {
      const lines = [
        `[paper-reader-ask:${marker}]`,
        '你正在论文阅读界面回答用户就选中片段提出的问题。请基于下面提供的译文、原文和相关图表作答；用中文，先直接回答，再给必要解释。若材料不足，请明确说明。',
        '',
        `论文：${paper.title?.en ?? ''}`,
      ]
      if (context.text !== '') {
        const selected = context.text.length > 12000 ? `${context.text.slice(0, 12000)}…` : context.text
        lines.push('', '用户选中的译文：', selected)
      }
      if (context.sentences.length > 0) {
        lines.push('', '对应的英文原文：')
        for (const sentence of context.sentences) {
          const section = sentence.section === undefined ? '' : `[${sentence.section}] `
          const page = sentence.pages !== undefined && sentence.pages.length > 0 ? ` (PDF p.${sentence.pages.join(', ')})` : ''
          lines.push(`- ${section}${sentence.en}${page}`)
        }
      }
      if (context.media.length > 0) {
        lines.push('', '相关图表：')
        for (const item of context.media) {
          const caption = item.captionZh ?? item.caption ?? ''
          const english = item.caption !== undefined && item.caption !== item.captionZh ? ` / ${item.caption}` : ''
          lines.push(`- ${item.label}（PDF 第 ${item.page} 页）：${caption}${english}`)
        }
        lines.push('', '相关图表的 PDF 截图会作为图片附件一并送入；请结合截图理解图表内容。')
      }
      lines.push('', `问题：${question}`)
      return lines.join('\n')
    }

    async function cropMediaImage(paper, item) {
      const page = paper.pdf?.pages?.find((candidate) => candidate.page === item.page)
      if (page === undefined || item.region === undefined) return undefined
      const image = await new Promise((resolve, reject) => {
        const node = new Image()
        node.onload = () => resolve(node)
        node.onerror = () => reject(new Error(`Could not load ${item.label}`))
        node.src = assetUrl(paper.id, page.image, paper.updatedAt)
      })
      const sx = Math.max(0, Math.floor(item.region.x * image.naturalWidth))
      const sy = Math.max(0, Math.floor(item.region.y * image.naturalHeight))
      const sw = Math.min(image.naturalWidth - sx, Math.ceil(item.region.w * image.naturalWidth))
      const sh = Math.min(image.naturalHeight - sy, Math.ceil(item.region.h * image.naturalHeight))
      if (sw < 8 || sh < 8) return undefined
      const scale = Math.min(1, 1400 / sw, 1400 / sh)
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(sw * scale))
      canvas.height = Math.max(1, Math.round(sh * scale))
      const context2d = canvas.getContext('2d')
      if (context2d === null) return undefined
      context2d.drawImage(image, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height)
      const url = canvas.toDataURL('image/jpeg', 0.86)
      return {
        data: url.slice(url.indexOf(',') + 1),
        mediaType: 'image/jpeg',
        name: item.label,
      }
    }

    function isNumberedSubheading(sentence) {
      return /^(?:\d+(?:\.\d+)+|[A-Z])\.\s/.test(sentence.en.trim())
    }

    function isRuninLabel(sentence, sentenceIndex, sentenceCount) {
      if (sentenceIndex !== 0 || sentenceCount < 2) return false
      const text = sentence.en.trim()
      return text.length < 90 && !/[.!?。！？:：]$/.test(text) && !isNumberedSubheading(sentence)
    }

    function mediaParts(item) {
      const [kind, ...rest] = String(item.label ?? '').split(' ')
      return { table: kind === 'Table', number: rest.join(' ') || '?' }
    }

    function mediaLabelText(t, item) {
      const { table, number } = mediaParts(item)
      return t(table ? 'reader.tableLabel' : 'reader.figureLabel', { number })
    }

    function mentionsMedia(text, item) {
      const { table, number } = mediaParts(item)
      if (number === '?') return false
      const pattern = table
        ? /\bTables?\s+([0-9][0-9A-Za-z]*(?:\s*(?:,|and|&|–|-)\s*[0-9][0-9A-Za-z]*)*)/gi
        : /\b(?:Figures?|Fig\.?)\s+([0-9][0-9A-Za-z]*(?:\s*(?:,|and|&|–|-)\s*[0-9][0-9A-Za-z]*)*)/gi
      for (const match of text.matchAll(pattern)) {
        const numbers = match[1].match(/[0-9][0-9A-Za-z]*/g) ?? []
        if (numbers.includes(number)) return true
      }
      return false
    }

    const ZhSentence = memo(function ZhSentence({
      t, sentence, numbered, runin, active, tabbable, onActivate, onActivateZh, onFocusSentence,
    }) {
      const pending = isPendingTranslation(sentence.zh)
      return h('span', {
        className: `${numbered
          ? 'dpr-zhSentence dpr-zhNumberedSubhead'
          : runin ? 'dpr-zhSentence dpr-zhRunin' : 'dpr-zhSentence'}${pending ? ' dpr-zhPending' : ''}`,
        lang: 'zh-CN',
        'data-active': active ? 'true' : 'false',
        'data-sentence-id': sentence.id,
        'data-pending': pending ? 'true' : undefined,
        role: 'button',
        tabIndex: tabbable ? 0 : -1,
        'aria-label': pending ? sentence.en : sentence.zh,
        onFocus: () => onFocusSentence(sentence.id),
        onClick: (event) => {
          if (typeof event.currentTarget.focus === 'function') event.currentTarget.focus()
          onActivateZh(sentence.id)
        },
        onKeyDown: (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            onActivate(sentence.id)
            return
          }
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
          const article = event.currentTarget.closest('.dpr-translationArticle')
          if (article === null) return
          const sentences = Array.from(article.querySelectorAll('[data-sentence-id]'))
          const index = sentences.indexOf(event.currentTarget)
          const next = sentences[index + (event.key === 'ArrowDown' ? 1 : -1)]
          if (next !== undefined && typeof next.focus === 'function') {
            event.preventDefault()
            next.focus()
          }
        },
      }, pending ? t('reader.translating') : h(RichText, { text: sentence.zh }))
    })

    const PdfPage = memo(function PdfPage({
      t, paperId, version, page, hotspots, mediaItems, activeIds, activeMediaId, onActivatePdf, onActivateMedia,
    }) {
      return h('div', {
        className: 'dpr-pdfPage',
        'data-pdf-page': page.page,
        style: { aspectRatio: `${page.width} / ${page.height}` },
      },
        h('span', { className: 'dpr-pdfPageNo' }, page.page),
        h('img', {
          className: 'dpr-pdfImage',
          src: assetUrl(paperId, page.image, version),
          alt: t('reader.pdfPageLabel', { page: page.page }),
          loading: 'lazy',
          decoding: 'async',
        }),
        hotspots.map((spot, index) => h('button', {
          key: `${spot.id}-${index}`,
          type: 'button',
          className: 'dpr-pdfHotspot',
          tabIndex: -1,
          'data-active': activeIds.has(spot.id) ? 'true' : 'false',
          'aria-label': t('reader.pdfSentence', { page: page.page }),
          style: {
            left: `${(spot.rect.x * 100).toFixed(4)}%`,
            top: `${(spot.rect.y * 100).toFixed(4)}%`,
            width: `${(spot.rect.w * 100).toFixed(4)}%`,
            height: `${(spot.rect.h * 100).toFixed(4)}%`,
          },
          onClick: () => onActivatePdf(spot.id),
        })),
        mediaItems.map((item) => h('button', {
          key: `media-${item.label}`,
          type: 'button',
          className: 'dpr-pdfMediaHotspot',
          tabIndex: -1,
          'data-active': activeMediaId === item.label ? 'true' : 'false',
          'aria-label': t('reader.mediaJump', { page: item.page }),
          style: {
            left: `${(item.region.x * 100).toFixed(4)}%`,
            top: `${(item.region.y * 100).toFixed(4)}%`,
            width: `${(item.region.w * 100).toFixed(4)}%`,
            height: `${(item.region.h * 100).toFixed(4)}%`,
          },
          onClick: () => onActivateMedia(item, true),
        })),
      )
    }, (prev, next) => (
      prev.t === next.t
      && prev.paperId === next.paperId
      && prev.version === next.version
      && prev.page === next.page
      && prev.hotspots === next.hotspots
      && prev.mediaItems === next.mediaItems
      && prev.activeMediaId === next.activeMediaId
      && prev.onActivatePdf === next.onActivatePdf
      && prev.onActivateMedia === next.onActivateMedia
      && sameSet(prev.activeIds, next.activeIds)
    ))

    function PdfEditionBody({
      t, paper, sourceById, activeIds, focusId, onFocusSentence, onActivate, onActivatePdf,
      onClearHighlights, onSelectionMenu, pdfPaneRef, zhPaneRef,
    }) {
      const pdf = paper.pdf
      const version = pdf.version ?? paper.updatedAt
      const pageCount = pdf.pageCount
      const untranslated = Array.isArray(pdf.untranslated) ? pdf.untranslated : EMPTY_LIST
      const hasTranslatedCaptions = useMemo(
        () => untranslated.some((item) => typeof item.captionZh === 'string' && item.captionZh !== ''),
        [untranslated],
      )
      const [zoom, setZoom] = useState(1)
      const [noticeOpen, setNoticeOpen] = useState(untranslated.length <= 6)
      const [panMode, setPanMode] = useState(false)
      const [columnFocus, setColumnFocus] = useState(false)
      const [activeMediaId, setActiveMediaId] = useState(null)
      const [currentPage, setCurrentPage] = useState(1)
      const [pageInput, setPageInput] = useState('1')
      const dragRef = useRef(null)
      const scrollEntryRef = useRef(null)
      const zoomPageRef = useRef(1)
      const currentPageRef = useRef(1)
      const sourceByIdRef = useRef(sourceById)
      sourceByIdRef.current = sourceById

      useEffect(() => {
        const pane = pdfPaneRef.current
        if (pane === null) return undefined
        let frame = 0
        const measure = () => {
          const pages = Array.from(pane.querySelectorAll('[data-pdf-page]'))
          if (pages.length === 0) return
          const top = pane.getBoundingClientRect().top
          let best = 1
          let distance = Number.POSITIVE_INFINITY
          for (const page of pages) {
            const next = Math.abs(page.getBoundingClientRect().top - top - 8)
            if (next < distance) {
              distance = next
              best = Number(page.getAttribute('data-pdf-page'))
            }
          }
          if (!Number.isFinite(best)) return
          zoomPageRef.current = best
          if (best !== currentPageRef.current) {
            currentPageRef.current = best
            setCurrentPage(best)
          }
        }
        // Layer scroll events are frequent; measuring every page at most once
        // per frame avoids a layout read per event while keeping the pager live.
        const schedule = () => {
          if (frame !== 0) return
          frame = window.requestAnimationFrame(() => {
            frame = 0
            measure()
          })
        }
        pane.addEventListener('scroll', schedule, { passive: true })
        schedule()
        return () => {
          pane.removeEventListener('scroll', schedule)
          if (frame !== 0) window.cancelAnimationFrame(frame)
        }
      }, [pdfPaneRef])

      useEffect(() => {
        setPageInput(String(currentPage))
      }, [currentPage])

      useEffect(() => {
        const pane = pdfPaneRef.current
        if (pane === null) return
        const page = pane.querySelector(`[data-pdf-page="${zoomPageRef.current}"]`)
        if (page === null) return
        const top = page.getBoundingClientRect().top - pane.getBoundingClientRect().top
        pane.scrollTo({ top: pane.scrollTop + top - 8, behavior: 'auto' })
      }, [zoom, pdfPaneRef])

      useEffect(() => {
        if (!columnFocus) return
        if (zoom < 1.5) {
          zoomPageRef.current = currentPage
          setZoom(2)
          return
        }
        showColumn()
      }, [columnFocus, activeIds, zoom])

      useEffect(() => {
        if (!columnFocus) return undefined
        const article = zhPaneRef.current
        const shell = article?.closest('.dpr-shellPdf')
        if (article === null || article === undefined || shell === null || shell === undefined) return undefined
        let frame = 0
        let lastId
        const update = () => {
          if (frame !== 0) return
          frame = window.requestAnimationFrame(() => {
            frame = 0
            const shellRect = shell.getBoundingClientRect()
            const readingLine = shellRect.top + shellRect.height * 0.32
            let bestDistance = Number.POSITIVE_INFINITY
            let bestId
            for (const node of article.querySelectorAll('.dpr-cellZh [data-sentence-id]')) {
              const rect = node.getBoundingClientRect()
              if (rect.bottom < shellRect.top || rect.top > shellRect.bottom) continue
              const distance = Math.abs(rect.top - readingLine)
              if (distance < bestDistance) {
                bestDistance = distance
                bestId = node.getAttribute('data-sentence-id')
              }
            }
            if (bestId === undefined || bestId === lastId) return
            lastId = bestId
            scrollToEntry(sourceByIdRef.current.get(bestId), 'auto')
          })
        }
        shell.addEventListener('scroll', update, { passive: true })
        update()
        return () => {
          shell.removeEventListener('scroll', update)
          if (frame !== 0) window.cancelAnimationFrame(frame)
        }
      }, [columnFocus, zhPaneRef])

      const goToPage = useCallback((value) => {
        const pane = pdfPaneRef.current
        if (pane === null) return
        const pageNumber = Math.max(1, Math.min(pageCount, Number(value) || 1))
        const page = pane.querySelector(`[data-pdf-page="${pageNumber}"]`)
        if (page === null) return
        const top = page.getBoundingClientRect().top - pane.getBoundingClientRect().top
        pane.scrollTo({ top: pane.scrollTop + top - 8, behavior: scrollBehavior() })
        zoomPageRef.current = pageNumber
        currentPageRef.current = pageNumber
        setCurrentPage(pageNumber)
        setPageInput(String(pageNumber))
      }, [pageCount, pdfPaneRef])


      const activateZh = useCallback((id) => {
        setActiveMediaId(null)
        onActivate(id)
      }, [onActivate])

      const activateSpot = useCallback((id) => {
        setActiveMediaId(null)
        onActivatePdf(id)
      }, [onActivatePdf])

      const changeZoom = (delta) => {
        zoomPageRef.current = currentPage
        setZoom((value) => Math.max(0.75, Math.min(3, Math.round((value + delta) * 4) / 4)))
      }

      const fitWidth = () => {
        zoomPageRef.current = currentPage
        setZoom(1)
      }
      const sourceForActive = () => {
        const preferred = activeIds.size > 0 ? activeIds.values().next().value : undefined
        if (preferred !== undefined) return sourceById.get(preferred)
        let fallback
        for (const entry of sourceById.values()) {
          if (entry.page === currentPage) return entry
          if (fallback === undefined) fallback = entry
        }
        return fallback
      }

      const scrollToEntry = (entry, behavior = scrollBehavior(), anchor = 0.22) => {
        const pane = pdfPaneRef.current
        if (pane === null || entry === undefined) return
        const page = pane.querySelector(`[data-pdf-page="${entry.page}"]`)
        if (page === null) return
        const rects = Array.isArray(entry.rects) ? entry.rects : []
        const rect = rects[0]
        if (rect === undefined) return
        const paneRect = pane.getBoundingClientRect()
        const pageRect = page.getBoundingClientRect()
        const centerX = rect.x + rect.w / 2
        const centerY = rect.y + rect.h / 2
        const left = pane.scrollLeft + pageRect.left - paneRect.left + pageRect.width * centerX - pane.clientWidth / 2
        const top = pane.scrollTop + pageRect.top - paneRect.top + pageRect.height * centerY - pane.clientHeight * anchor
        zoomPageRef.current = entry.page
        currentPageRef.current = entry.page
        setCurrentPage(entry.page)
        setPageInput(String(entry.page))
        pane.scrollTo({ left: Math.max(0, left), top: Math.max(0, top), behavior })
      }
      scrollEntryRef.current = scrollToEntry

      const showColumn = () => {
        scrollToEntry(sourceForActive())
      }

      const beginPan = (event) => {
        if (!panMode || event.button !== 0) return
        const pane = event.currentTarget
        dragRef.current = {
          pointerId: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          left: pane.scrollLeft,
          top: pane.scrollTop,
        }
        if (typeof pane.setPointerCapture === 'function') pane.setPointerCapture(event.pointerId)
        event.preventDefault()
      }

      const movePan = (event) => {
        const drag = dragRef.current
        if (drag === null || drag.pointerId !== event.pointerId) return
        const pane = event.currentTarget
        pane.scrollLeft = drag.left - (event.clientX - drag.x)
        pane.scrollTop = drag.top - (event.clientY - drag.y)
        event.preventDefault()
      }

      const endPan = (event) => {
        const drag = dragRef.current
        if (drag === null || drag.pointerId !== event.pointerId) return
        dragRef.current = null
        if (typeof event.currentTarget.releasePointerCapture === 'function') {
          event.currentTarget.releasePointerCapture(event.pointerId)
        }
      }

      const layout = useMemo(() => {
        const overlays = new Map()
        const proseSections = []
        const sectionPages = new Map()
        let mappedCount = 0
        for (const section of paper.sections) {
          const paragraphs = []
          let min = Number.POSITIVE_INFINITY
          let max = Number.NEGATIVE_INFINITY
          for (let blockIndex = 0; blockIndex < section.blocks.length; blockIndex += 1) {
            const block = section.blocks[blockIndex]
            if (block.kind !== 'paragraph') continue
            paragraphs.push({ block, blockIndex })
            for (const sentence of block.sentences) {
              const source = sentence.source
              if (!Array.isArray(source) || source.length === 0) continue
              mappedCount += 1
              for (const entry of source) {
                if (typeof entry.page === 'number') {
                  if (entry.page < min) min = entry.page
                  if (entry.page > max) max = entry.page
                }
                let hotspots = overlays.get(entry.page)
                if (hotspots === undefined) {
                  hotspots = []
                  overlays.set(entry.page, hotspots)
                }
                for (const rect of entry.rects) hotspots.push({ id: sentence.id, rect })
              }
            }
          }
          if (paragraphs.length > 0) proseSections.push({ ...section, paragraphs })
          if (Number.isFinite(min)) sectionPages.set(section.id, { min, max })
        }
        return { overlays, mappedCount, proseSections, sectionPages }
      }, [paper])

      const mediaByPage = useMemo(() => {
        const byPage = new Map()
        for (const item of untranslated) {
          if (item.region === undefined) continue
          let items = byPage.get(item.page)
          if (items === undefined) {
            items = []
            byPage.set(item.page, items)
          }
          items.push(item)
        }
        return byPage
      }, [untranslated])

      const mediaPlacements = useMemo(() => {
        const placements = new Map()
        for (const item of untranslated) {
          let target
          for (const section of paper.sections) {
            for (let blockIndex = 0; blockIndex < section.blocks.length; blockIndex += 1) {
              const block = section.blocks[blockIndex]
              if (block.kind !== 'paragraph') continue
              if (block.sentences.some((sentence) => mentionsMedia(sentence.en, item))) {
                target = { sectionId: section.id, blockIndex }
                break
              }
            }
            if (target !== undefined) break
          }
          if (target === undefined) {
            for (const section of paper.sections) {
              const range = layout.sectionPages.get(section.id)
              if (range === undefined || item.page < range.min || item.page > range.max) continue
              const last = section.blocks
                .map((block, blockIndex) => ({ block, blockIndex }))
                .filter(({ block }) => block.kind === 'paragraph')
                .pop()
              if (last !== undefined) target = { sectionId: section.id, blockIndex: last.blockIndex }
              if (target !== undefined) break
            }
          }
          if (target === undefined) continue
          const key = `${target.sectionId}:${target.blockIndex}`
          let items = placements.get(key)
          if (items === undefined) {
            items = []
            placements.set(key, items)
          }
          items.push(item)
        }
        return placements
      }, [paper, untranslated, layout.sectionPages])

      const activeByPage = useMemo(() => {
        if (activeIds.size === 0) return undefined
        const byPage = new Map()
        for (const id of activeIds) {
          const source = sourceById.get(id)
          if (source === undefined) continue
          let ids = byPage.get(source.page)
          if (ids === undefined) {
            ids = new Set()
            byPage.set(source.page, ids)
          }
          ids.add(id)
        }
        return byPage
      }, [activeIds, sourceById])

      const handleSelectionMenu = (event) => {
        const selection = window.getSelection()
        if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return
        const range = selection.getRangeAt(0)
        const article = event.currentTarget
        if (!article.contains(range.commonAncestorContainer)) return
        if (!(event.target instanceof Node) || !range.intersectsNode(event.target)) return
        const text = selection.toString().trim()
        if (text === '') return
        const selectedIds = new Set()
        for (const node of article.querySelectorAll('[data-sentence-id]')) {
          try {
            if (range.intersectsNode(node)) selectedIds.add(node.getAttribute('data-sentence-id'))
          } catch {
            // Ignore a stale selection range.
          }
        }
        const sentences = []
        for (const section of paper.sections) {
          for (const block of section.blocks) {
            if (block.kind !== 'paragraph') continue
            for (const sentence of block.sentences) {
              if (!selectedIds.has(sentence.id)) continue
              const pages = Array.isArray(sentence.source)
                ? Array.from(new Set(sentence.source.map((entry) => entry.page)))
                : []
              sentences.push({
                id: sentence.id,
                en: sentence.en,
                zh: isPendingTranslation(sentence.zh) ? '' : sentence.zh,
                section: section.heading?.zh ?? section.heading?.en ?? section.id,
                pages,
              })
            }
          }
        }
        const media = []
        const seenMedia = new Set()
        const addMedia = (item) => {
          if (item === undefined || seenMedia.has(item.label) || media.length >= 4) return
          seenMedia.add(item.label)
          media.push(item)
        }
        for (const sentence of sentences) {
          for (const item of untranslated) if (mentionsMedia(sentence.en, item)) addMedia(item)
        }
        if (activeMediaId !== null) addMedia(untranslated.find((item) => item.label === activeMediaId))
        const mediaNode = event.target instanceof Element ? event.target.closest('[data-media-id]') : null
        if (mediaNode !== null) addMedia(untranslated.find((item) => item.label === mediaNode.getAttribute('data-media-id')))
        const rect = range.getBoundingClientRect()
        event.preventDefault()
        onSelectionMenu({
          text,
          sentences: sentences.slice(0, 30),
          media,
          anchor: {
            left: rect.left,
            top: rect.top,
            right: rect.right,
            bottom: rect.bottom,
            width: rect.width,
            height: rect.height,
          },
        }, event.clientX, event.clientY)
      }

      const activateMedia = useCallback((item, scrollCard) => {
        onClearHighlights()
        setActiveMediaId(item.label)
        if (item.region === undefined) goToPage(item.page)
        else scrollEntryRef.current?.({ page: item.page, rects: [item.region] }, scrollBehavior(), 0.35)
        if (!scrollCard) return
        const article = zhPaneRef.current
        if (article === null) return
        let card
        for (const node of article.querySelectorAll('[data-media-id]')) {
          if (node.getAttribute('data-media-id') === item.label) {
            card = node
            break
          }
        }
        if (card !== undefined) {
          card.scrollIntoView({ behavior: scrollBehavior(), block: 'center', inline: 'nearest' })
          return
        }
        // The media note is normally placed beside the paragraph that mentions
        // the figure/table. If that placement is unavailable, land on the
        // section whose page range contains the media instead of leaving the
        // reading column where it was.
        let sectionId
        for (const [id, range] of layout.sectionPages) {
          if (item.page >= range.min && item.page <= range.max) {
            sectionId = id
            break
          }
        }
        if (sectionId === undefined) sectionId = paper.sections[0]?.id
        if (sectionId === undefined) return
        const section = article.querySelector(`[data-section="${sectionId}"]`)
        if (section !== null) section.scrollIntoView({ behavior: scrollBehavior(), block: 'start', inline: 'nearest' })
      }, [goToPage, layout.sectionPages, onClearHighlights, paper.sections, zhPaneRef])

      return h(React.Fragment, null,
        h('div', { className: 'dpr-guide' }, h(GuideIcon), h('span', null, t('reader.pdfGuide'))),
        layout.mappedCount === 0 && h('div', { className: 'dpr-pdfBodyNote', role: 'status' }, t('reader.pdfUnmapped')),
        h('div', { className: 'dpr-readingSpread' },
          h('article', { className: 'dpr-translationArticle', ref: zhPaneRef, onContextMenu: handleSelectionMenu },
            untranslated.length > 0 && h('details', {
              className: 'dpr-untranslatedNotice',
              open: noticeOpen,
              'aria-label': t('reader.untranslatedTitle'),
              onToggle: (event) => setNoticeOpen(event.currentTarget.open),
            },
              h('summary', { className: 'dpr-untranslatedSummary' },
                h('span', { className: 'dpr-untranslatedMark', 'aria-hidden': true }, '!'),
                h('span', { className: 'dpr-untranslatedSummaryTitle' }, t(hasTranslatedCaptions ? 'reader.untranslatedTitle' : 'reader.untranslatedTitleSource')),
                h('span', { className: 'dpr-untranslatedCount' }, untranslated.length),
              ),
              h('p', { className: 'dpr-untranslatedBody' }, t(hasTranslatedCaptions ? 'reader.untranslatedBody' : 'reader.untranslatedBodySource')),
              h('div', { className: 'dpr-untranslatedList' },
                untranslated.map((item) => h('button', {
                  type: 'button',
                  className: 'dpr-untranslatedItem',
                  key: `${item.kind}-${item.label}-${item.page}`,
                  'data-active': activeMediaId === item.label ? 'true' : 'false',
                  onClick: () => activateMedia(item, true),
                },
                  h('span', { className: 'dpr-untranslatedItemTop' },
                    h('strong', null, mediaLabelText(t, item)),
                    h('span', null, t('reader.pdfPageShort', { page: item.page })),
                  ),
                  h('span', { className: 'dpr-untranslatedCaption' }, h(RichText, { text: item.captionZh ?? item.caption ?? '' })),
                )),
              ),
            ),
            layout.proseSections.map((section) => h('section', {
              className: 'dpr-zhSection',
              key: section.id,
              'data-section': section.id,
            },
              h('header', { className: 'dpr-zhSectionHead' },
                h('p', { className: 'dpr-zhSectionKicker', lang: 'en' }, section.heading.en),
                h('h2', {
                  className: isPendingTranslation(section.heading.zh) ? 'dpr-zhSectionHeading dpr-zhPending' : 'dpr-zhSectionHeading',
                  lang: 'zh-CN',
                }, isPendingTranslation(section.heading.zh) ? t('reader.translating') : section.heading.zh),
              ),
              section.paragraphs.map(({ block, blockIndex }) => {
                const media = mediaPlacements.get(`${section.id}:${blockIndex}`) ?? []
                return h(React.Fragment, { key: `p-${blockIndex}` },
                  h('p', {
                    className: 'dpr-zhParagraph',
                  },
                    block.sentences.map((sentence, sentenceIndex) => h(ZhSentence, {
                      key: sentence.id,
                      t,
                      sentence,
                      numbered: isNumberedSubheading(sentence),
                      runin: isRuninLabel(sentence, sentenceIndex, block.sentences.length),
                      active: activeIds.has(sentence.id),
                      tabbable: focusId === sentence.id,
                      onActivate,
                      onActivateZh: activateZh,
                      onFocusSentence,
                    })),
                  ),
                  media.length > 0 && h('div', { className: 'dpr-mediaNotes' },
                    media.map((item) => h('button', {
                      type: 'button',
                      className: 'dpr-mediaNote',
                      key: `${item.kind}-${item.label}-${item.page}`,
                      'data-media-id': item.label,
                      'data-active': activeMediaId === item.label ? 'true' : 'false',
                      title: t('reader.mediaJump', { page: item.page }),
                      onClick: () => activateMedia(item, false),
                    },
                      h('span', { className: 'dpr-mediaNoteLabel' }, mediaLabelText(t, item)),
                      h('span', { className: 'dpr-mediaNoteCaption' }, h(RichText, { text: item.captionZh ?? item.caption ?? '' })),
                      h('span', { className: 'dpr-mediaNotePage' },
                        t('reader.pdfPageShort', { page: item.page }),
                        h(ArrowIcon),
                      ),
                    )),
                  ),
                )
              }),
            )),
          ),
          h('aside', { className: 'dpr-pdfSidebar', 'aria-label': t('reader.originalPdf') },
            h('header', { className: 'dpr-paneHead' },
              h('span', { className: 'dpr-paneTitle' }, t('reader.originalPdf')),
              h('a', {
                className: 'dpr-sourceLink',
                href: assetUrl(paper.id, pdf.file, version),
                target: '_blank',
                rel: 'noreferrer noopener',
              }, t('reader.pdfOpen'), h(ArrowIcon)),
            ),
            h('div', { className: 'dpr-pdfToolbar', role: 'toolbar', 'aria-label': t('reader.pdfControls') },
              h('div', { className: 'dpr-pdfPager' },
                h('button', {
                  type: 'button',
                  className: 'dpr-pdfToolButton',
                  disabled: currentPage <= 1,
                  'aria-label': t('reader.pdfPrevPage'),
                  title: t('reader.pdfPrevPage'),
                  onClick: () => goToPage(currentPage - 1),
                }, h(ChevronIcon, { direction: 'left' })),
                h('input', {
                  className: 'dpr-pdfPageInput',
                  type: 'number',
                  inputMode: 'numeric',
                  min: 1,
                  max: pageCount,
                  value: pageInput,
                  'aria-label': t('reader.pdfPageInput'),
                  onChange: (event) => setPageInput(event.target.value.replace(/[^0-9]/g, '')),
                  onKeyDown: (event) => {
                    if (event.key !== 'Enter') return
                    event.preventDefault()
                    goToPage(Number(pageInput) || currentPage)
                  },
                  onBlur: () => goToPage(Number(pageInput) || currentPage),
                }),
                h('span', { className: 'dpr-pdfPageTotal' }, `/ ${pageCount}`),
                h('button', {
                  type: 'button',
                  className: 'dpr-pdfToolButton',
                  disabled: currentPage >= pageCount,
                  'aria-label': t('reader.pdfNextPage'),
                  title: t('reader.pdfNextPage'),
                  onClick: () => goToPage(currentPage + 1),
                }, h(ChevronIcon, { direction: 'right' })),
              ),
              h('div', { className: 'dpr-pdfZoom' },
                h('button', {
                  type: 'button',
                  className: 'dpr-pdfToolButton',
                  'aria-label': t('reader.pdfZoomOut'),
                  title: t('reader.pdfZoomOut'),
                  onClick: () => changeZoom(-0.25),
                }, h(MinusIcon)),
                h('span', { className: 'dpr-pdfZoomValue', title: t('reader.pdfZoomRelative') }, `${Math.round(zoom * 100)}%`),
                h('button', {
                  type: 'button',
                  className: 'dpr-pdfToolButton',
                  'aria-label': t('reader.pdfZoomIn'),
                  title: t('reader.pdfZoomIn'),
                  onClick: () => changeZoom(0.25),
                }, h(PlusIcon)),
                h('button', {
                  type: 'button',
                  className: zoom === 1 ? 'dpr-pdfToolButton isActive' : 'dpr-pdfToolButton',
                  'aria-label': t('reader.pdfFitWidth'),
                  title: t('reader.pdfFitWidth'),
                  onClick: fitWidth,
                }, h(FitIcon)),
              ),
              h('button', {
                type: 'button',
                className: columnFocus ? 'dpr-pdfToolButton isActive' : 'dpr-pdfToolButton',
                'aria-pressed': columnFocus,
                'aria-label': t('reader.pdfColumnFocus'),
                title: t('reader.pdfColumnFocus'),
                onClick: () => {
                  dragRef.current = null
                  if (columnFocus) {
                    setColumnFocus(false)
                    setPanMode(false)
                    zoomPageRef.current = currentPage
                    setZoom(1)
                  } else {
                    setColumnFocus(true)
                    setPanMode(true)
                  }
                },
              }, h('span', { className: 'dpr-pdfToolLabel' }, columnFocus ? t('reader.pdfTwoColumns') : t('reader.pdfFocusColumn'))),
              h('button', {
                type: 'button',
                className: panMode ? 'dpr-pdfToolButton isActive' : 'dpr-pdfToolButton',
                'aria-pressed': panMode,
                'aria-label': t('reader.pdfPanMode'),
                title: t('reader.pdfPanMode'),
                onClick: () => {
                  dragRef.current = null
                  setPanMode((value) => !value)
                },
              }, h(PanIcon)),
            ),
            h('div', {
              className: panMode ? 'dpr-pdfScroll isPanMode' : 'dpr-pdfScroll',
              ref: pdfPaneRef,
              style: { '--dpr-pdf-zoom': String(zoom) },
              onPointerDown: beginPan,
              onPointerMove: movePan,
              onPointerUp: endPan,
              onPointerCancel: endPan,
            },
              pdf.pages.map((page) => {
                const hotspots = layout.overlays.get(page.page) ?? EMPTY_LIST
                const mediaItems = mediaByPage.get(page.page) ?? EMPTY_LIST
                const activeMedia = activeMediaId !== null && mediaItems.some((item) => item.label === activeMediaId)
                  ? activeMediaId
                  : null
                return h(PdfPage, {
                  key: page.page,
                  t,
                  paperId: paper.id,
                  version,
                  page,
                  hotspots,
                  mediaItems,
                  activeIds: activeByPage?.get(page.page) ?? EMPTY_SET,
                  activeMediaId: activeMedia,
                  onActivatePdf: activateSpot,
                  onActivateMedia: activateMedia,
                })
              }),
            ),
          ),
        ),
      )
    }

    function AskDialog({ t, sessions, paper, context, anchor, onClose }) {
      const [question, setQuestion] = useState('')
      const [phase, setPhase] = useState('idle')
      const [answer, setAnswer] = useState('')
      const [error, setError] = useState(null)
      const [heard, setHeard] = useState(false)
      const [toolFeedback, setToolFeedback] = useState('')
      const inputRef = useRef(null)
      const cardRef = useRef(null)
      const referenceRef = useRef(null)
      const stopRef = useRef(null)
      const timerRef = useRef(0)
      const feedbackTimer = useRef(0)
      const aliveRef = useRef(true)

      const cleanup = () => {
        if (stopRef.current !== null) {
          try { stopRef.current() } catch {}
          stopRef.current = null
        }
        if (timerRef.current !== 0) {
          window.clearTimeout(timerRef.current)
          timerRef.current = 0
        }
        if (feedbackTimer.current !== 0) {
          window.clearTimeout(feedbackTimer.current)
          feedbackTimer.current = 0
        }
        if (referenceRef.current !== null) {
          try { referenceRef.current.release() } catch {}
          referenceRef.current = null
        }
      }

      useEffect(() => {
        if (inputRef.current !== null) inputRef.current.focus()
        const onKey = (event) => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          onClose()
        }
        const onPointer = (event) => {
          if (cardRef.current !== null && cardRef.current.contains(event.target)) return
          onClose()
        }
        document.addEventListener('keydown', onKey)
        document.addEventListener('pointerdown', onPointer, true)
        return () => {
          aliveRef.current = false
          document.removeEventListener('keydown', onKey)
          document.removeEventListener('pointerdown', onPointer, true)
          cleanup()
        }
      }, [])

      useEffect(() => {
        const input = inputRef.current
        if (input === null) return
        input.style.height = 'auto'
        input.style.height = `${Math.min(128, Math.max(26, input.scrollHeight))}px`
        if (phase !== 'running' && document.activeElement !== input) input.focus()
      }, [question, phase])

      const ask = async () => {
        const text = question.trim()
        if (text === '' || phase === 'running') return
        cleanup()
        setPhase('running')
        setAnswer('')
        setError(null)
        setHeard(false)
        let finishWatch = () => {}
        try {
          if (sessions === undefined) throw new Error(t('ask.noSession'))
          const sessionId = activeSessionId ?? resolveSessionId(sessions)
          if (sessionId === undefined) throw new Error(t('ask.noSession'))
          const reference = sessions.retain(sessionId, { source: 'gateway' })
          referenceRef.current = reference
          const binding = await reference.ready
          if (!aliveRef.current) {
            cleanup()
            return
          }
          const baseline = highestEventSeq(binding.eventSource.getSnapshot().entries)
          const marker = `paper-reader-ask-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
          const prompt = buildAskPrompt(paper, context, text, marker)
          const imageParts = []
          for (const item of context.media.slice(0, 3)) {
            try {
              const image = await cropMediaImage(paper, item)
              if (image !== undefined) imageParts.push({ type: 'image', mediaType: image.mediaType, data: image.data, name: image.name })
            } catch {
              // Caption text is still sent when a crop cannot be loaded.
            }
          }
          if (!aliveRef.current) {
            cleanup()
            return
          }
          let result = await binding.session.prompt([{ type: 'text', text: prompt }, ...imageParts], 'queue')
          if (!result?.ok && imageParts.length > 0) {
            result = await binding.session.prompt([{ type: 'text', text: prompt }], 'queue')
          }
          if (!result?.ok) throw new Error(result?.error?.message ?? 'DSH rejected the prompt')
          let markerSeq = null
          let lastAnswer = ''
          let finished = false
          let unsubscribe = () => {}
          finishWatch = () => {
            finished = true
            unsubscribe()
            if (stopRef.current === unsubscribe) stopRef.current = null
            if (timerRef.current !== 0) {
              window.clearTimeout(timerRef.current)
              timerRef.current = 0
            }
          }
          const process = () => {
            if (!aliveRef.current || finished) return
            const entries = binding.eventSource.getSnapshot().entries
            for (const entry of entries) {
              if (entry.type !== 'event') continue
              const event = entry.event
              if (!Number.isFinite(event.seq) || event.seq <= baseline) continue
              if (markerSeq === null) {
                if (event.type === 'user/message' && JSON.stringify(event.data).includes(marker)) {
                  markerSeq = event.seq
                  setHeard(true)
                }
                continue
              }
              if (event.seq <= markerSeq) continue
              if (event.type === 'assistant/message') {
                const next = assistantText(event.data?.message)
                if (next !== '') {
                  lastAnswer = next
                  setAnswer(next)
                }
              }
              if (event.type === 'turn/end') {
                finishWatch()
                if (!aliveRef.current) return
                if (lastAnswer !== '') setPhase('done')
                else {
                  setPhase('error')
                  setError(t('ask.empty'))
                }
                return
              }
            }
          }
          unsubscribe = binding.eventSource.subscribe(process)
          stopRef.current = unsubscribe
          process()
          timerRef.current = window.setTimeout(() => {
            if (!aliveRef.current || finished) return
            finishWatch()
            setPhase('error')
            setError(t('ask.timeout'))
          }, 5 * 60 * 1000)
        } catch (caught) {
          cleanup()
          if (!aliveRef.current) return
          setPhase('error')
          setError(t('ask.error', { message: caught instanceof Error ? caught.message : String(caught) }))
        }
      }

      const writeSelectionToClipboard = async () => {
        const text = context.text
        if (typeof text !== 'string' || text === '') return false
        try {
          await navigator.clipboard.writeText(text)
          return true
        } catch {
          try {
            const area = document.createElement('textarea')
            area.value = text
            area.style.position = 'fixed'
            area.style.opacity = '0'
            document.body.appendChild(area)
            area.select()
            const copied = document.execCommand('copy')
            area.remove()
            return copied
          } catch {
            return false
          }
        }
      }

      const showFeedback = (text) => {
        setToolFeedback(text)
        if (feedbackTimer.current !== 0) window.clearTimeout(feedbackTimer.current)
        feedbackTimer.current = window.setTimeout(() => setToolFeedback(''), 1600)
      }

      const copySelection = async () => {
        showFeedback(await writeSelectionToClipboard() ? t('ask.copied') : t('ask.copyFailed'))
      }

      const again = () => {
        cleanup()
        setPhase('idle')
        setAnswer('')
        setError(null)
        setHeard(false)
        setQuestion('')
      }

      const viewportWidth = typeof window === 'undefined' ? 1200 : window.innerWidth
      const viewportHeight = typeof window === 'undefined' ? 800 : window.innerHeight
      const split = viewportWidth > 900
      const width = Math.max(240, Math.min(540, split ? viewportWidth * 0.5 - 26 : viewportWidth - 26))
      const selection = anchor ?? {
        left: viewportWidth / 2,
        top: viewportHeight / 3,
        right: viewportWidth / 2,
        bottom: viewportHeight / 3,
        width: 0,
        height: 0,
      }
      const center = selection.left + selection.width / 2
      const leftMax = split ? Math.max(12, viewportWidth * 0.5 - width - 12) : Math.max(12, viewportWidth - width - 12)
      const left = Math.max(12, Math.min(leftMax, center - width / 2))
      const spaceBelow = viewportHeight - selection.bottom - 12
      const spaceAbove = selection.top - 12
      const above = spaceBelow < 250 && spaceAbove > 220
      const top = above ? selection.top - 10 : selection.bottom + 10
      const maxHeight = Math.max(220, Math.min(560, above ? spaceAbove : spaceBelow))
      const notch = Math.max(20, Math.min(width - 20, center - left))
      const running = phase === 'running'
      const status = heard ? t('ask.waiting') : t('ask.queued')
      return h('div', {
        className: 'dpr-askPopWrap',
        ref: cardRef,
        'data-placement': above ? 'above' : 'below',
        style: {
          left: `${left}px`,
          top: `${top}px`,
          width: `${width}px`,
          transform: above ? 'translateY(-100%)' : 'none',
          '--dpr-ask-notch-x': `${notch}px`,
        },
      },
        h('span', { className: 'dpr-askNotch', 'aria-hidden': true }),
        h('section', {
          className: 'dpr-askPopover',
          role: 'dialog',
          'aria-modal': 'false',
          'aria-label': t('ask.title'),
          style: { maxHeight: `${maxHeight}px` },
        },
          h('header', { className: 'dpr-askPopHeader' },
            h('div', { className: 'dpr-askPopLead' },
              h('span', { className: 'dpr-askPopMark' }, h(Mark, { size: 16 })),
              h('span', null, t('ask.ask')),
            ),
            h('span', { className: 'dpr-askPopMeta' },
              t('ask.sourceCount', { count: context.sentences.length }),
              ' · ',
              t('ask.mediaCount', { count: context.media.length }),
            ),
            h('button', { type: 'button', className: 'dpr-askPopClose', onClick: onClose, 'aria-label': t('ask.close') }, '×'),
          ),
          (running || phase === 'done') && question.trim() !== '' && h('p', { className: 'dpr-askPopQuestion' }, question),
          running && h('div', { className: 'dpr-askPopRunning', 'aria-live': 'polite' },
            h('span', { className: 'dpr-askAvatar' }, 'D'),
            h('span', { className: 'dpr-askSpinner', 'aria-hidden': true }),
            h('span', null, status),
          ),
          (phase === 'idle' || phase === 'error') && h(React.Fragment, null,
            error !== null && h('div', { className: 'dpr-askPopError', role: 'alert' }, error),
            h('textarea', {
              ref: inputRef,
              className: 'dpr-askPopInput',
              value: question,
              placeholder: t('ask.popPlaceholder'),
              rows: 1,
              onChange: (event) => setQuestion(event.target.value),
              onKeyDown: (event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault()
                  void ask()
                }
              },
            }),
            h('div', { className: 'dpr-askPopFooter' },
              h('div', { className: 'dpr-askPopTools' },
                h('button', { type: 'button', className: 'dpr-askPopTool', onClick: () => { void copySelection() } },
                  h(CopyIcon), h('span', null, t('ask.copy'))),
                toolFeedback !== '' && h('span', { className: 'dpr-askPopFeedback' }, toolFeedback),
              ),
              h('div', { className: 'dpr-askPopAskActions' },
                h('span', { className: 'dpr-askPopHint' }, t('ask.enter')),
                h('button', {
                  type: 'button',
                  className: 'dpr-askPopSend',
                  disabled: question.trim() === '',
                  onClick: () => { void ask() },
                }, h(SendIcon), h('span', null, t('ask.send'))),
              ),
            ),
          ),
          answer !== '' && h('div', { className: 'dpr-askPopAnswer', 'aria-live': 'polite' },
            h('div', { className: 'dpr-askPopAnswerHead' },
              h('span', { className: 'dpr-askAvatar' }, 'D'),
              h('span', null, 'DSH'),
              h('span', { className: 'dpr-askPopState' }, t('ask.answer')),
            ),
            h('div', { className: 'dpr-askPopAnswerBody' }, answer),
          ),
          phase === 'done' && answer !== '' && h('div', { className: 'dpr-askPopDone' },
            h('button', { type: 'button', className: 'dpr-askPopGhost', onClick: again },
              h(AskIcon), h('span', null, t('ask.again'))),
          ),
        ),
      )
    }

    function ReaderSkeleton({ t, onBack, onClose }) {
      return h('div', { className: 'dpr-shell dpr-readerLoading' },
        h('div', { className: 'dpr-readerBar' },
          onClose !== undefined && h('button', { type: 'button', className: 'dpr-closeButton', onClick: onClose }, h(BackIcon), h('span', null, t('overlay.back'))),
          h('button', { type: 'button', className: 'dpr-back', onClick: onBack }, h(BackIcon), h('span', null, t('reader.back'))),
        ),
        h('div', { 'aria-busy': 'true' },
          h('span', { className: 'dpr-srOnly' }, t('reader.loading')),
          h('div', { className: 'dpr-skeleton dpr-skeletonTitle' }),
          h('div', { className: 'dpr-skeleton dpr-skeletonLine dpr-skeletonLineShort', style: { marginTop: '18px' } }),
          h('div', { className: 'dpr-readerLoadingGrid' },
            h('div', { className: 'dpr-readerLoadingCol' },
              h('div', { className: 'dpr-skeleton dpr-skeletonLine' }),
              h('div', { className: 'dpr-skeleton dpr-skeletonLine' }),
              h('div', { className: 'dpr-skeleton dpr-skeletonLine dpr-skeletonLineShort' }),
            ),
            h('div', { className: 'dpr-readerLoadingCol' },
              h('div', { className: 'dpr-skeleton dpr-skeletonLine' }),
              h('div', { className: 'dpr-skeleton dpr-skeletonLine dpr-skeletonLineShort' }),
              h('div', { className: 'dpr-skeleton dpr-skeletonLine' }),
            ),
          ),
        ),
      )
    }

    /** The last Chinese sentence node touched by a selection, in document order. */
    function lastZhSentenceNode(article, range) {
      let last
      for (const node of article.querySelectorAll('[data-sentence-id]')) {
        if (node.closest('.dpr-cellEn') !== null) continue
        try {
          if (range.intersectsNode(node)) last = node
        } catch {
          // A range can become stale while the user is still dragging.
        }
      }
      return last
    }

    /** Keep the active Chinese sentence on the typewriter's center line. */
    function centerSentenceNode(node) {
      if (node === null || node === undefined) return
      node.scrollIntoView({ behavior: scrollBehavior(), block: 'center', inline: 'nearest' })
    }

    function ReaderView({ t, state, onBack, onRefresh, onClose, sessions }) {
      const [activeIds, setActiveIds] = useState(() => new Set())
      const [focusId, setFocusId] = useState(null)
      const [askContext, setAskContext] = useState(null)
      const articleRef = useRef(null)
      const pdfPaneRef = useRef(null)
      const zhPaneRef = useRef(null)
      const selectionTimer = useRef(0)
      const selectionText = useRef('')
      const centerSelectionRef = useRef(false)
      const paper = state.status === 'ready' ? state.paper : undefined
      const isPdf = paper?.pdf !== undefined
      const sourceById = useMemo(() => buildSourceMap(paper), [paper])
      const sourceByIdRef = useRef(sourceById)
      sourceByIdRef.current = sourceById

      useEffect(() => {
        selectionText.current = ''
        setActiveIds(new Set())
      }, [state.id])

      useEffect(() => {
        if (!isPdf || activeIds.size === 0) return
        const pane = pdfPaneRef.current
        if (pane === null) return
        const firstId = activeIds.values().next().value
        const source = sourceByIdRef.current.get(firstId)
        if (source === undefined) return
        const page = pane.querySelector(`[data-pdf-page="${source.page}"]`)
        if (page === null) return
        const paneRect = pane.getBoundingClientRect()
        const pageRect = page.getBoundingClientRect()
        const pageTop = pane.scrollTop + pageRect.top - paneRect.top
        const firstRect = source.rects?.[0]
        pane.scrollTo({
          top: Math.max(0, firstRect === undefined
            ? pageTop - 12
            : pageTop + firstRect.y * pageRect.height - pane.clientHeight * 0.3),
          behavior: scrollBehavior(),
        })
      }, [activeIds, isPdf])

      useEffect(() => {
        if (paper === undefined) {
          setFocusId(null)
          return
        }
        let first
        for (const section of paper.sections) {
          for (const block of section.blocks) {
            if (block.kind === 'paragraph' && block.sentences !== undefined) {
              first = block.sentences[0]?.id
              break
            }
          }
          if (first !== undefined) break
        }
        setFocusId(first ?? null)
      }, [state.id])

      useEffect(() => {
        const handler = (event) => {
          if (event.key !== 'Escape' || activeIds.size === 0) return
          selectionText.current = ''
          setActiveIds(new Set())
          const selection = window.getSelection()
          if (selection !== null) selection.removeAllRanges()
        }
        window.addEventListener('keydown', handler)
        return () => window.removeEventListener('keydown', handler)
      }, [activeIds.size])

      useEffect(() => () => {
        if (selectionTimer.current !== 0) window.clearTimeout(selectionTimer.current)
      }, [])

      const syncSelection = useCallback((center = false) => {
        const article = articleRef.current
        if (article === null) return
        const selection = window.getSelection()
        if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return
        const range = selection.getRangeAt(0)
        if (!article.contains(range.commonAncestorContainer)) return
        const text = selection.toString()
        const centerTarget = center ? lastZhSentenceNode(article, range) : undefined
        if (text === selectionText.current) {
          if (centerTarget !== undefined) centerSentenceNode(centerTarget)
          return
        }
        selectionText.current = text
        const found = new Set()
        let last
        for (const node of article.querySelectorAll('[data-sentence-id]')) {
          try {
            if (range.intersectsNode(node)) {
              found.add(node.getAttribute('data-sentence-id'))
              if (node.closest('.dpr-cellEn') === null) last = node
            }
          } catch {
            // A range can become stale while the user is still dragging.
          }
        }
        if (found.size > 0) setActiveIds(found)
        if (center) centerSentenceNode(centerTarget ?? last)
      }, [])

      const scheduleSelection = useCallback((center = false) => {
        if (center === true) centerSelectionRef.current = true
        if (selectionTimer.current !== 0) window.clearTimeout(selectionTimer.current)
        // Dragging fires selectionchange continuously; scan the article once the
        // pointer settles instead of intersecting every sentence on each tick.
        selectionTimer.current = window.setTimeout(() => {
          const shouldCenter = centerSelectionRef.current
          centerSelectionRef.current = false
          syncSelection(shouldCenter)
        }, 80)
      }, [syncSelection])

      useEffect(() => {
        const onSelectionChange = () => {
          const article = articleRef.current
          if (article === null) return
          const selection = window.getSelection()
          if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return
          const range = selection.getRangeAt(0)
          if (!article.contains(range.commonAncestorContainer)) return
          scheduleSelection()
        }
        document.addEventListener('selectionchange', onSelectionChange)
        return () => document.removeEventListener('selectionchange', onSelectionChange)
      }, [scheduleSelection])

      const activate = useCallback((id) => {
        const selection = window.getSelection()
        if (selection !== null && !selection.isCollapsed && selection.toString().trim() !== '') return
        setActiveIds(new Set([id]))
        const article = zhPaneRef.current ?? articleRef.current
        if (article === null) return
        let target
        for (const node of article.querySelectorAll('[data-sentence-id]')) {
          if (node.getAttribute('data-sentence-id') !== id) continue
          if (node.closest('.dpr-cellEn') !== null) continue
          target = node
          if (node.classList.contains('dpr-zhSentence') || node.closest('.dpr-cellZh') !== null) break
        }
        centerSentenceNode(target)
      }, [])

      const activateFromPdf = useCallback((id) => {
        setActiveIds(new Set([id]))
        const pane = zhPaneRef.current
        if (pane === null) return
        const row = Array.from(pane.querySelectorAll('[data-sentence-id]'))
          .find((element) => element.getAttribute('data-sentence-id') === id)
        if (row !== undefined) {
          row.scrollIntoView({ behavior: scrollBehavior(), block: 'center', inline: 'nearest' })
        }
      }, [])

      const openAskSelection = useCallback((context) => {
        setAskContext(context)
      }, [])

      const clearHighlight = useCallback(() => {
        selectionText.current = ''
        setActiveIds(new Set())
        const selection = window.getSelection()
        if (selection !== null) selection.removeAllRanges()
      }, [])

      if (state.status === 'loading') return h(ReaderSkeleton, { t, onBack, onClose })
      if (state.status === 'error' || paper === undefined) {
        return h('div', { className: 'dpr-shell' },
          h('div', { className: 'dpr-readerBar' },
            onClose !== undefined && h('button', { type: 'button', className: 'dpr-closeButton', onClick: onClose }, h(BackIcon), h('span', null, t('overlay.back'))),
            h('button', { type: 'button', className: 'dpr-back', onClick: onBack }, h(BackIcon), h('span', null, t('reader.back'))),
          ),
          h(ErrorBox, {
            t,
            title: t('reader.errorTitle'),
            body: t('reader.errorBody'),
            onRetry: onRefresh,
            onBack,
          }),
        )
      }

      const title = paperTitlePair(paper)
      const subtitle = pair(paper.subtitle)
      const authors = authorsText(paper.authors)
      const meta = metaText(paper)
      const sections = paper.sections
      const count = sentenceCount(paper)
      const sourceUrl = typeof paper.source?.url === 'string' && /^https?:\/\//i.test(paper.source.url) ? paper.source.url : undefined
      const activeCount = activeIds.size
      const sourceNote = typeof paper.source?.note === 'string' ? paper.source.note : ''
      const translation = paper.translation
      const draft = translation?.status === 'draft'
      const translatedUnits = Number.isInteger(translation?.translated) ? translation.translated : 0
      const totalUnits = Number.isInteger(translation?.total) && translation.total > 0 ? translation.total : 0
      const draftPercent = totalUnits > 0 ? Math.round((translatedUnits / totalUnits) * 100) : 0

      return h(React.Fragment, null,
        h('div', { className: paper.pdf === undefined ? 'dpr-shell' : 'dpr-shell dpr-shellPdf' },
        h('div', { className: 'dpr-readerBar' },
          h('div', { className: 'dpr-readerBarLeft' },
            onClose !== undefined && h('button', { type: 'button', className: 'dpr-closeButton', onClick: onClose }, h(BackIcon), h('span', null, t('overlay.back'))),
            h('button', { type: 'button', className: 'dpr-back', onClick: onBack }, h(BackIcon), h('span', null, t('reader.back'))),
          ),
          h('div', { className: 'dpr-readerBarRight' },
            draft && h('span', {
              className: 'dpr-draftStatus',
              role: 'status',
              title: t('reader.draftNote'),
            },
              h('span', { className: 'dpr-draftDot', 'aria-hidden': true }),
              h('span', null, t('reader.draftProgress', { translated: translatedUnits, total: totalUnits })),
              h('span', { className: 'dpr-draftPercent' }, `${draftPercent}%`),
            ),
            h('span', { className: 'dpr-readingBadge' }, t('reader.bilingual')),
            activeCount > 0 && h('span', { className: 'dpr-activeCount' }, t('reader.selected', { count: activeCount })),
            activeCount > 0 && h('button', { type: 'button', className: 'dpr-clear', onClick: clearHighlight }, t('reader.clear')),
            h('button', {
              type: 'button',
              className: 'dpr-iconButton',
              'aria-label': t('reader.refresh'),
              title: t('reader.refresh'),
              onClick: onRefresh,
            }, h(RefreshIcon)),
          ),
        ),
        h('article', {
          className: 'dpr-paper',
          ref: articleRef,
          'aria-label': title.en,
          onMouseUp: () => scheduleSelection(true),
          onPointerUp: () => scheduleSelection(true),
          onKeyUp: () => scheduleSelection(true),
        },
          h('header', { className: isPdf ? 'dpr-paperHead dpr-paperHeadPdf' : 'dpr-paperHead' },
            h('div', { className: 'dpr-paperTopline' },
              h('span', { className: 'dpr-eyebrow', style: { marginBottom: 0 } }, t('reader.bilingual')),
              paper.demo === true && h('span', { className: 'dpr-sampleTag' }, t('reader.sample')),
              isPdf && h('span', { className: 'dpr-sampleTag dpr-pdfTag' }, t('reader.pdfEdition')),
            ),
            h('h1', { className: 'dpr-paperTitle', lang: 'en', tabIndex: -1, 'data-dpr-focus': 'reader-title' }, title.en),
            title.zh !== '' && h('p', { className: 'dpr-paperTitleZh', lang: 'zh-CN' }, title.zh),
            (subtitle.en !== '' || subtitle.zh !== '') && h('p', { className: 'dpr-paperSubtitle', lang: 'en' },
              subtitle.en,
              subtitle.zh !== '' && h('span', { className: 'dpr-paperSubtitleZh', lang: 'zh-CN' }, subtitle.zh),
            ),
            authors !== '' && h('p', { className: 'dpr-byline' }, authors),
            h('div', { className: 'dpr-metaLine' },
              meta !== '' && h('span', null, meta),
              meta !== '' && h('span', { className: 'dpr-metaSep', 'aria-hidden': true }, '/'),
              h('span', null, `${sections.length} ${countWord(t, sections.length, 'index.sectionOne', 'index.sectionMany')} · ${count} ${countWord(t, count, 'index.pairOne', 'index.pairMany')}`),
              sourceUrl !== undefined && h(React.Fragment, null,
                h('span', { className: 'dpr-metaSep', 'aria-hidden': true }, '/'),
                h('a', {
                  className: 'dpr-sourceLink',
                  href: sourceUrl,
                  target: '_blank',
                  rel: 'noreferrer noopener',
                }, t('reader.openSource'), h(ArrowIcon)),
              ),
            ),
          ),
          isPdf
            ? h(PdfEditionBody, {
              t,
              paper,
              sourceById,
              activeIds,
              focusId,
              onFocusSentence: setFocusId,
              onActivate: activate,
              onActivatePdf: activateFromPdf,
              onClearHighlights: clearHighlight,
              onSelectionMenu: openAskSelection,
              pdfPaneRef,
              zhPaneRef,
            })
            : h('div', { className: 'dpr-readingLayout' },
            h('nav', { className: 'dpr-toc', 'aria-label': t('reader.contents') },
              h('p', { className: 'dpr-tocLabel' }, t('reader.contents')),
              h('ol', { className: 'dpr-tocList' },
                sections.map((section) => h('li', { key: section.id },
                  h('button', {
                    type: 'button',
                    className: 'dpr-tocLink',
                    onClick: () => scrollIntoView(`dpr-section-${section.id}`),
                  },
                    h('span', null, section.heading.en),
                    h('span', { className: 'dpr-tocZh', lang: 'zh-CN' }, isPendingTranslation(section.heading.zh) ? t('reader.translating') : section.heading.zh),
                  ),
                )),
              ),
            ),
            h('div', { className: 'dpr-articleMain' },
              h('div', { className: 'dpr-guide' }, h(GuideIcon), h('span', null, t('reader.guide'))),
              h('div', { className: 'dpr-columnHeads', 'aria-hidden': true },
                h('div', { className: 'dpr-columnHead' }, t('reader.original'), h('span', { className: 'dpr-columnLang' }, t('reader.originalShort'))),
                h('div', { className: 'dpr-columnHead' }, t('reader.translation'), h('span', { className: 'dpr-columnLang' }, t('reader.translationShort'))),
              ),
              sections.map((section) => h(PaperSection, {
                key: section.id,
                t,
                paperId: paper.id,
                paperVersion: paper.updatedAt,
                section,
                activeIds,
                onActivate: activate,
                focusId,
                onFocusSentence: setFocusId,
              })),
            ),
          ),
          h('footer', { className: 'dpr-paperFooter' },
            h('span', null, t('reader.end')),
            h('div', { style: { display: 'flex', alignItems: 'center', gap: '16px' } },
              sourceNote !== '' && h('span', { style: { letterSpacing: 0, textTransform: 'none', fontWeight: 400 } }, sourceNote),
              h('button', {
                type: 'button',
                className: 'dpr-textButton',
                onClick: () => scrollIntoView('dpr-page-top'),
              }, t('reader.backTop')),
            ),
          ),
          h('span', {
            className: 'dpr-srOnly',
            role: 'status',
            'aria-live': 'polite',
            'aria-atomic': 'true',
          }, activeCount > 0 ? t('reader.selected', { count: activeCount }) : ''),
        ),
      ),
      askContext !== null && h(AskDialog, {
        t,
        sessions,
        paper,
        context: askContext,
        anchor: askContext.anchor,
        onClose: () => setAskContext(null),
      }),
    )
    }

    function userMessageContainsMarker(data, marker) {
      if (typeof marker !== 'string' || marker === '') return false
      const content = data?.content
      if (Array.isArray(content)) {
        for (const block of content) {
          if (block !== null && typeof block === 'object' && block.type === 'text'
            && typeof block.text === 'string' && block.text.includes(marker)) return true
        }
      }
      try {
        return JSON.stringify(data).includes(marker)
      } catch {
        return false
      }
    }

    function analyzeProcessing(entries, baselineSeq, snapshot, marker) {
      let promptSeen = false
      let promptSeq = baselineSeq
      let started = false
      let read = false
      let writing = false
      let publish = false
      let turnEnded = false
      let stopReason = null
      let failure = false
      for (const entry of entries) {
        if (entry.type !== 'event') continue
        const event = entry.event
        if (!Number.isFinite(event.seq) || event.seq <= baselineSeq) continue
        // The loop opens the turn before it claims the queued prompt, so the
        // import turn's `turn/start` precedes the marker `user/message`.
        if (event.type === 'turn/start') started = true
        if (!promptSeen) {
          if (event.type === 'user/message' && userMessageContainsMarker(event.data, marker)) {
            promptSeen = true
            promptSeq = event.seq
          }
          continue
        }
        if (event.seq <= promptSeq) continue
        if (event.type === 'tool/call') {
          const name = event.data?.name
          if (name === 'paper_reader_publish') publish = true
          else if (['read', 'read_image', 'bash', 'glob', 'grep', 'exec_command'].includes(name)) read = true
          else if (['write', 'edit', 'apply_patch', 'str_replace_editor'].includes(name)) writing = true
        } else if (event.type === 'assistant/message') {
          if (read) writing = true
        } else if (event.type === 'turn/end') {
          turnEnded = true
          const kind = event.data?.reason?.kind
          if (typeof kind === 'string') stopReason = kind
          if (kind === 'error') failure = true
        }
      }
      let percent = 8
      let stage = 'process.uploaded'
      if (promptSeen) {
        percent = 20
        stage = 'process.waiting'
      }
      if (promptSeen && (started || snapshot.running)) {
        percent = 22
        stage = 'process.starting'
      }
      if (read) {
        percent = 42
        stage = 'process.reading'
      }
      if (writing) {
        percent = 66
        stage = 'process.translating'
      }
      if (publish) {
        percent = 88
        stage = 'process.publishing'
      }
      return { percent, stage, started, turnEnded, failure, promptSeen, stopReason }
    }

    // DSH-like live transcript for the import conversation: the same reasoning
    // blocks, tool calls, results, and failures the chat panel shows, rebuilt
    // from the Session event window on every publication.
    const FEED_MAX_THINK = 20000
    const FEED_MAX_TEXT = 12000
    const FEED_MAX_RESULT = 6000
    const FEED_MAX_ARGS = 4000
    const FEED_MAX_ROWS = 120

    function feedTruncate(value, max, mode = 'head') {
      let text = typeof value === 'string' ? value : ''
      if (text.indexOf('\r') !== -1) text = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
      if (text.indexOf('\u001b') !== -1) text = text.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '')
      if (text.length <= max) return { text, total: text.length, truncated: false }
      return {
        text: mode === 'tail' ? `…${text.slice(text.length - max)}` : `${text.slice(0, max)}…`,
        total: text.length,
        truncated: true,
      }
    }

    function feedContentText(content) {
      if (typeof content === 'string') return content.trim()
      if (!Array.isArray(content)) return ''
      const parts = []
      for (const block of content) {
        if (block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string') {
          parts.push(block.text)
        }
      }
      return parts.join('\n').trim()
    }

    function feedMessageText(message) {
      return feedContentText(message?.content)
    }

    function feedMessageReasoning(message) {
      const content = message?.content
      if (!Array.isArray(content)) return ''
      const parts = []
      for (const block of content) {
        if (block !== null && typeof block === 'object' && block.type === 'reasoning' && typeof block.text === 'string') {
          parts.push(block.text)
        }
      }
      return parts.join('\n\n').trim()
    }

    function feedArgsText(raw) {
      if (typeof raw !== 'string' || raw.trim() === '') return ''
      try {
        return JSON.stringify(JSON.parse(raw), null, 2)
      } catch {
        return raw
      }
    }

    function feedToolSummary(name, raw) {
      let args
      try {
        args = JSON.parse(raw)
      } catch {
        args = undefined
      }
      if (args === null || typeof args !== 'object' || Array.isArray(args)) {
        return feedTruncate(typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '', 110).text
      }
      const pick = (keys) => {
        for (const key of keys) {
          const value = args[key]
          if (typeof value === 'string' && value.trim() !== '') return value.trim().replace(/\s+/g, ' ')
        }
        return undefined
      }
      if (name === 'bash' || name === 'exec_command' || name === 'terminal_send') {
        return feedTruncate(pick(['command', 'cmd', 'description']) ?? '', 110).text
      }
      const preferred = pick(['description', 'file_path', 'path', 'pattern', 'query', 'url', 'skill', 'name'])
      if (preferred !== undefined) return feedTruncate(preferred, 110).text
      const keys = Object.keys(args)
      return keys.length === 0 ? '' : keys.slice(0, 4).join(', ')
    }

    function buildProcessFeed(entries, baselineSeq, marker, cache) {
      const items = []
      const toolPositions = new Map()
      const noticePositions = new Map()
      const liveAttempts = new Map()
      const settledSteps = new Set()
      const memo = cache ?? new Map()
      let promptSeq = null

      const memoized = (key, build) => {
        if (memo.has(key)) return memo.get(key)
        const value = build()
        memo.set(key, value)
        return value
      }
      const addNotice = (notice) => {
        if (noticePositions.has(notice.id)) return
        noticePositions.set(notice.id, items.length)
        items.push(notice)
      }

      for (const entry of entries) {
        if (entry.type === 'transient') {
          const event = entry.event
          if (event === null || typeof event !== 'object' || event.type !== 'assistant/live-chunk') continue
          if (promptSeq === null) continue
          const data = event.data
          const chunk = data?.chunk
          if (chunk === null || typeof chunk !== 'object') continue
          const key = String(data.attemptId)
          let attempt = liveAttempts.get(key)
          if (attempt === undefined) {
            attempt = { key, turn: data.turn, step: data.step, reasoning: '', text: '', closed: false }
            liveAttempts.set(key, attempt)
          }
          if (chunk.type === 'reasoning-delta' && typeof chunk.text === 'string') attempt.reasoning += chunk.text
          else if (chunk.type === 'text-delta' && typeof chunk.text === 'string') attempt.text += chunk.text
          continue
        }
        if (entry.type !== 'event') continue
        const event = entry.event
        if (event === null || typeof event !== 'object') continue
        const seq = event.seq
        if (!Number.isFinite(seq) || seq <= baselineSeq) continue
        if (promptSeq === null) {
          if (event.type === 'user/message' && userMessageContainsMarker(event.data, marker)) promptSeq = seq
          continue
        }
        if (seq <= promptSeq) continue
        if (event.type === 'assistant/message') {
          const data = event.data ?? {}
          let attempt
          if (Number.isFinite(data.turn) && Number.isFinite(data.step)) {
            settledSteps.add(`${data.turn}:${data.step}`)
          }
          for (const [key, candidate] of liveAttempts) {
            if (candidate.turn === data.turn && candidate.step === data.step) {
              attempt = candidate
              liveAttempts.delete(key)
            }
          }
          const stepId = Number.isFinite(data.turn) && Number.isFinite(data.step) ? `${data.turn}-${data.step}` : `s${seq}`
          // Settled messages normally carry reasoning and text; a provider that
          // streams without persisting them still keeps the streamed prefix, so
          // resolve the fallback inside the memo (the transient rows disappear
          // from the window right after settlement).
          const content = memoized(`m:${seq}`, () => {
            const reasoning = feedMessageReasoning(data.message)
            const reply = feedMessageText(data.message)
            return {
              reasoning: reasoning.trim() !== '' ? reasoning : (attempt?.reasoning ?? ''),
              reply: reply.trim() !== '' ? reply : (attempt?.text ?? ''),
            }
          })
          const thinking = feedTruncate(content.reasoning, FEED_MAX_THINK, 'tail')
          if (thinking.text.trim() !== '') {
            items.push({
              kind: 'thinking',
              id: `think-${stepId}`,
              text: thinking.text,
              truncated: thinking.truncated,
              total: thinking.total,
            })
          }
          const reply = feedTruncate(content.reply, FEED_MAX_TEXT, 'tail')
          if (reply.text.trim() !== '') {
            items.push({
              kind: 'text',
              id: `text-${stepId}`,
              text: reply.text,
              truncated: reply.truncated,
              total: reply.total,
            })
          }
          continue
        }
        if (event.type === 'assistant/attempt') {
          const data = event.data ?? {}
          for (const [key, attempt] of liveAttempts) {
            if (attempt.turn === data.turn && attempt.step === data.step) liveAttempts.delete(key)
          }
          continue
        }
        if (event.type === 'tool/call') {
          const data = event.data ?? {}
          const callId = String(data.callId ?? '')
          if (callId === '' || toolPositions.has(callId)) continue
          const prepared = memoized(`c:${seq}`, () => {
            const args = feedTruncate(feedArgsText(data.arguments), FEED_MAX_ARGS)
            return { args, summary: feedToolSummary(data.name, data.arguments) }
          })
          toolPositions.set(callId, items.length)
          items.push({
            kind: 'tool',
            id: `tool-${callId}`,
            callId,
            name: typeof data.name === 'string' ? data.name : '',
            summary: prepared.summary,
            args: prepared.args.text,
            argsTruncated: prepared.args.truncated,
            argsTotal: prepared.args.total,
            status: 'running',
            result: '',
            resultTruncated: false,
            resultTotal: 0,
            errorReason: '',
            time: Number.isFinite(event.time) ? event.time : undefined,
            endTime: undefined,
          })
          continue
        }
        if (event.type === 'tool/result') {
          const data = event.data ?? {}
          const message = data.message
          const callId = String(message?.toolCallId ?? '')
          const position = toolPositions.get(callId)
          if (position === undefined) continue
          const prepared = memoized(`r:${seq}`, () => {
            const result = feedTruncate(feedMessageText(message), FEED_MAX_RESULT)
            let errorReason = ''
            if (typeof data.error?.reason === 'string' && data.error.reason !== '') {
              errorReason = data.error.reason
            } else if (message?.isError === true && result.text.trim() === '') {
              errorReason = typeof data.error?.code === 'string' ? data.error.code : ''
            }
            return { result, errorReason }
          })
          const item = items[position]
          item.status = message?.isError === true ? 'error' : 'done'
          item.result = prepared.result.text
          item.resultTruncated = prepared.result.truncated
          item.resultTotal = prepared.result.total
          item.errorReason = prepared.errorReason
          if (Number.isFinite(event.time)) item.endTime = event.time
          continue
        }
        if (event.type === 'turn/end') {
          const reason = event.data?.reason
          const kind = reason !== null && typeof reason === 'object' && typeof reason.kind === 'string' ? reason.kind : 'completed'
          for (const attempt of liveAttempts.values()) attempt.closed = true
          if (kind === 'error') {
            const detail = typeof reason.error?.message === 'string' ? reason.error.message : ''
            const failure = feedTruncate(detail, FEED_MAX_RESULT)
            for (const item of items) {
              if (item.kind === 'tool' && item.status === 'running') {
                item.status = 'error'
                if (Number.isFinite(event.time)) item.endTime = event.time
              }
            }
            items.push({ kind: 'error', id: `error-${seq}`, text: failure.text })
          } else if (kind === 'aborted' || kind === 'interrupted' || kind === 'forked') {
            addNotice({ kind: 'notice', id: `stop-${seq}`, notice: 'stopped' })
          } else if (kind === 'blocked') {
            addNotice({ kind: 'notice', id: `stop-${seq}`, notice: 'blocked' })
          } else if (kind === 'max-tokens') {
            addNotice({ kind: 'notice', id: `stop-${seq}`, notice: 'max-tokens' })
          }
          continue
        }
        if (event.type === 'approval/asked') {
          const data = event.data ?? {}
          const approvalId = String(data.id ?? seq)
          addNotice({
            kind: 'notice',
            id: `approval-${approvalId}`,
            notice: 'approval',
            approvalId,
            toolName: typeof data.toolName === 'string' ? data.toolName : '',
            state: 'asked',
          })
          continue
        }
        if (event.type === 'approval/decided') {
          const data = event.data ?? {}
          const position = noticePositions.get(`approval-${String(data.id ?? '')}`)
          if (position !== undefined) {
            items[position].state = typeof data.outcome === 'string' ? data.outcome : 'unavailable'
          }
          continue
        }
        if (event.type === 'llm/retry') {
          const data = event.data ?? {}
          for (const [key, attempt] of liveAttempts) {
            if (attempt.turn === data.turn && attempt.step === data.step) liveAttempts.delete(key)
          }
          addNotice({
            kind: 'notice',
            id: `retry-${String(data.retryId ?? seq)}`,
            notice: 'retry',
            retry: Number.isFinite(data.retry) ? data.retry : undefined,
            maxRetries: Number.isFinite(data.maxRetries) ? data.maxRetries : undefined,
            delayMs: Number.isFinite(data.delayMs) ? data.delayMs : 0,
            reason: typeof data.failure?.message === 'string' ? data.failure.message : '',
            started: false,
          })
          continue
        }
        if (event.type === 'llm/retry-started') {
          const data = event.data ?? {}
          const position = noticePositions.get(`retry-${String(data.retryId ?? '')}`)
          if (position !== undefined) {
            items[position].started = true
            if (Number.isFinite(data.retry)) items[position].retry = data.retry
          }
        }
      }

      for (const attempt of liveAttempts.values()) {
        if (settledSteps.has(`${attempt.turn}:${attempt.step}`)) continue
        const stepId = `${attempt.turn}-${attempt.step}`
        const thinking = feedTruncate(attempt.reasoning, FEED_MAX_THINK, 'tail')
        if (thinking.text.trim() !== '') {
          items.push({
            kind: 'thinking',
            id: `think-${stepId}`,
            text: thinking.text,
            truncated: thinking.truncated,
            total: thinking.total,
            live: attempt.closed !== true,
          })
        }
        const reply = feedTruncate(attempt.text, FEED_MAX_TEXT, 'tail')
        if (reply.text.trim() !== '') {
          items.push({
            kind: 'text',
            id: `text-${stepId}`,
            text: reply.text,
            truncated: reply.truncated,
            total: reply.total,
            live: attempt.closed !== true,
          })
        }
      }
      return items
    }

    function FeedIcon({ kind, size = 13 }) {
      if (kind === 'thinking') {
        return h('svg', { width: size, height: size, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true },
          h('path', { d: 'M10 2.6l1.7 4.4 4.4 1.7-4.4 1.7L10 14.8 8.3 10.4 3.9 8.7l4.4-1.7L10 2.6Z', stroke: 'currentColor', strokeWidth: 1.2, strokeLinejoin: 'round' }),
          h('path', { d: 'M15.4 13.6l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7.7-1.8Z', fill: 'currentColor' }),
        )
      }
      if (kind === 'tool') {
        return h('svg', { width: size, height: size, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true },
          h('path', { d: 'M4.2 5.4l3.3 3.3M3.6 6l3.3 3.3-1.4 1.4-3.3-3.3L3.6 6Z', stroke: 'currentColor', strokeWidth: 1.2, strokeLinejoin: 'round' }),
          h('path', { d: 'M10.2 9.8l6.2 6.2M10.2 9.8a2.3 2.3 0 0 0 3.2 3.2', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round' }),
        )
      }
      if (kind === 'reply') {
        return h('svg', { width: size, height: size, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true },
          h('path', { d: 'M4 5.6A1.6 1.6 0 0 1 5.6 4h8.8A1.6 1.6 0 0 1 16 5.6v6.8a1.6 1.6 0 0 1-1.6 1.6H9.4L6 16.8V14h-.4A1.6 1.6 0 0 1 4 12.4V5.6Z', stroke: 'currentColor', strokeWidth: 1.3, strokeLinejoin: 'round' }),
        )
      }
      if (kind === 'error') {
        return h('svg', { width: size, height: size, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true },
          h('circle', { cx: 10, cy: 10, r: 6.8, stroke: 'currentColor', strokeWidth: 1.3 }),
          h('path', { d: 'M10 6.4v4.4M10 13.4v.6', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }),
        )
      }
      return h('svg', { width: size, height: size, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M10 3.2v13.6M3.2 10h13.6M5.2 5.2l9.6 9.6M14.8 5.2l-9.6 9.6', stroke: 'currentColor', strokeWidth: 1.1, strokeLinecap: 'round' }),
      )
    }

    function formatFeedDuration(item) {
      if (!Number.isFinite(item.time) || !Number.isFinite(item.endTime) || item.endTime < item.time) return ''
      return Math.max(0.1, (item.endTime - item.time) / 1000).toFixed(1)
    }

    function processNoticeText(t, item) {
      if (item.notice === 'approval') {
        const tool = item.toolName !== '' ? item.toolName : t('process.toolFallback')
        if (item.state === 'asked') return t('process.approvalAsked', { tool })
        if (item.state === 'allowed-once') return t('process.approvalAllowed', { tool })
        if (item.state === 'rejected') return t('process.approvalRejected', { tool })
        if (item.state === 'cancelled') return t('process.approvalCancelled', { tool })
        return t('process.approvalUnavailable', { tool })
      }
      if (item.notice === 'retry') {
        if (item.started === true) {
          return t('process.retryStarted', { retry: item.retry ?? 1, max: item.maxRetries ?? '?' })
        }
        const delay = Math.max(0, Math.round((Number.isFinite(item.delayMs) ? item.delayMs : 0) / 1000))
        const reason = item.reason !== '' ? item.reason : '—'
        return item.maxRetries !== undefined
          ? t('process.retryCount', { retry: item.retry ?? 1, max: item.maxRetries, delay, reason })
          : t('process.retrySimple', { retry: item.retry ?? 1, delay, reason })
      }
      if (item.notice === 'blocked') return t('process.blocked')
      if (item.notice === 'max-tokens') return t('process.maxTokens')
      return t('process.stopped')
    }

    function ProcessFeedRow({ t, item }) {
      const [open, setOpen] = useState(item.kind === 'thinking')
      const thinkRef = useRef(null)
      const thinkPinnedRef = useRef(true)
      const toggle = () => setOpen((value) => !value)
      const onThinkScroll = () => {
        const body = thinkRef.current
        if (body === null) return
        thinkPinnedRef.current = body.scrollHeight - body.scrollTop - body.clientHeight < 24
      }
      useEffect(() => {
        if (item.kind !== 'thinking' || item.live !== true || !open) return
        const body = thinkRef.current
        if (body === null || !thinkPinnedRef.current) return
        body.scrollTop = body.scrollHeight
      }, [item.kind, item.live, item.text, open])
      if (item.kind === 'thinking') {
        return h('div', { className: 'dpr-feedRow', 'data-kind': 'thinking', 'data-open': open ? 'true' : undefined },
          h('span', { className: 'dpr-feedRail' }, h(FeedIcon, { kind: 'thinking' })),
          h('div', { className: 'dpr-feedRowMain' },
            h('button', {
              type: 'button',
              className: 'dpr-feedToggle',
              'aria-expanded': open,
              onClick: toggle,
            },
              h('span', { className: 'dpr-feedChevron' }, h(ChevronIcon)),
              h('span', { className: 'dpr-feedTitle', 'data-live': item.live === true ? 'true' : undefined }, item.live === true ? t('process.thinkLive') : t('process.think')),
            ),
            open && h('div', { className: 'dpr-feedThinkBody', ref: thinkRef, onScroll: onThinkScroll }, item.text),
            open && item.truncated === true && h('p', { className: 'dpr-feedTruncated' }, t('process.truncated', { total: item.total })),
          ),
        )
      }
      if (item.kind === 'tool') {
        const duration = formatFeedDuration(item)
        const statusLabel = item.status === 'running'
          ? t('process.toolRunning')
          : item.status === 'error' ? t('process.toolFailed') : t('process.toolDone')
        const toolName = item.name !== '' ? item.name : t('process.toolFallback')
        return h('div', { className: 'dpr-feedRow', 'data-kind': 'tool', 'data-status': item.status, 'data-open': open ? 'true' : undefined },
          h('span', { className: 'dpr-feedRail' }, h(FeedIcon, { kind: 'tool' })),
          h('div', { className: 'dpr-feedRowMain' },
            h('button', {
              type: 'button',
              className: 'dpr-feedToggle',
              'aria-expanded': open,
              onClick: toggle,
            },
              h('span', { className: 'dpr-feedChevron' }, h(ChevronIcon)),
              h('span', { className: 'dpr-feedToolName' }, toolName),
              item.summary !== '' && h('span', { className: 'dpr-feedSummary' }, item.summary),
              duration !== '' && h('span', { className: 'dpr-feedDuration' }, t('process.duration', { time: duration })),
              h('span', { className: 'dpr-feedStatus', 'data-status': item.status }, statusLabel),
            ),
            item.status === 'error' && item.errorReason !== '' && h('p', { className: 'dpr-feedError' }, item.errorReason),
            open && item.args !== '' && h('div', null,
              h('p', { className: 'dpr-feedPreLabel' }, t('process.arguments')),
              h('pre', { className: 'dpr-feedPre' }, item.args),
              item.argsTruncated === true && h('p', { className: 'dpr-feedTruncated' }, t('process.truncated', { total: item.argsTotal })),
            ),
            open && item.result !== '' && h('div', null,
              h('p', { className: 'dpr-feedPreLabel' }, t('process.result')),
              h('pre', { className: 'dpr-feedPre' }, item.result),
              item.resultTruncated === true && h('p', { className: 'dpr-feedTruncated' }, t('process.truncated', { total: item.resultTotal })),
            ),
          ),
        )
      }
      if (item.kind === 'text') {
        return h('div', { className: 'dpr-feedRow', 'data-kind': 'text' },
          h('span', { className: 'dpr-feedRail' }, h(FeedIcon, { kind: 'reply' })),
          h('div', { className: 'dpr-feedRowMain' },
            h('div', { className: 'dpr-feedToggle', style: { cursor: 'default' } },
              h('span', { className: 'dpr-feedTitle' }, t('process.reply')),
              item.live === true && h('span', { className: 'dpr-feedStatus', 'data-status': 'running' }, t('process.liveBadge')),
            ),
            h('div', { className: 'dpr-feedBodyText' }, item.text),
            item.truncated === true && h('p', { className: 'dpr-feedTruncated' }, t('process.truncated', { total: item.total })),
          ),
        )
      }
      if (item.kind === 'error') {
        return h('div', { className: 'dpr-feedRow', 'data-kind': 'error' },
          h('span', { className: 'dpr-feedRail' }, h(FeedIcon, { kind: 'error' })),
          h('div', { className: 'dpr-feedRowMain' },
            h('p', { className: 'dpr-feedError' }, item.text !== '' ? item.text : t('process.failed')),
          ),
        )
      }
      const tone = item.notice === 'approval'
        ? item.state === 'asked' ? 'brand' : item.state === 'allowed-once' ? 'muted' : 'error'
        : item.notice === 'blocked' ? 'error' : 'muted'
      return h('div', { className: 'dpr-feedRow', 'data-kind': 'notice', 'data-tone': tone },
        h('span', { className: 'dpr-feedRail' }, h(FeedIcon, { kind: tone === 'error' ? 'error' : 'notice' })),
        h('div', { className: 'dpr-feedRowMain' },
          h('p', { className: 'dpr-feedNotice', 'data-tone': tone }, processNoticeText(t, item)),
        ),
      )
    }

    function ProcessFeed({ t, items, live }) {
      const bodyRef = useRef(null)
      const pinnedRef = useRef(true)
      const visible = items.length > FEED_MAX_ROWS ? items.slice(items.length - FEED_MAX_ROWS) : items
      useEffect(() => {
        const body = bodyRef.current
        if (body === null || !pinnedRef.current) return
        body.scrollTop = body.scrollHeight
      })
      const onScroll = () => {
        const body = bodyRef.current
        if (body === null) return
        pinnedRef.current = body.scrollHeight - body.scrollTop - body.clientHeight < 32
      }
      return h('div', { className: 'dpr-feed' },
        h('div', { className: 'dpr-feedHead' },
          h(FeedIcon, { kind: 'feed' }),
          h('span', null, t('process.live')),
          h('span', { className: 'dpr-feedState', role: 'status', 'aria-live': 'polite', 'data-live': live === true ? 'true' : 'false' },
            live === true
              ? t('process.liveBadge')
              : live === false ? t('process.liveDone') : t('process.waiting')),
        ),
        h('div', { className: 'dpr-feedBody', ref: bodyRef, onScroll, role: 'region', 'aria-label': t('process.live'), tabIndex: 0 },
          visible.length === 0
            ? h('p', { className: 'dpr-feedEmpty' }, t('process.feedWaiting'))
            : visible.map((item) => h(ProcessFeedRow, { key: item.id, t, item })),
        ),
      )
    }

    function ProcessingView({ t, job, onDone, onBack, onClose }) {
      const [view, setView] = useState({
        percent: Number.isFinite(job.percent) ? job.percent : 8,
        stage: 'process.uploaded',
        error: job.status === 'error' ? (job.message ?? t('process.failed')) : null,
        feed: [],
        live: null,
      })
      const finished = useRef(false)
      const endTimer = useRef(0)
      const [elapsed, setElapsed] = useState(0)
      const startedAtRef = useRef(Date.now())
      const feedCacheRef = useRef(new Map())

      useEffect(() => {
        const timer = window.setInterval(() => {
          setElapsed(Math.floor((Date.now() - startedAtRef.current) / 1000))
        }, 1000)
        return () => window.clearInterval(timer)
      }, [])

      useEffect(() => {
        if (job.status === 'error') {
          setView((current) => ({ ...current, error: job.message ?? t('process.failed') }))
        }
      }, [job.status, job.message, t])

      useEffect(() => {
        const binding = job.binding
        if (binding === undefined) return undefined
        const update = () => {
          if (finished.current) return
          const entries = binding.eventSource.getSnapshot().entries
          const snapshot = binding.session.getSnapshot()
          const analysis = analyzeProcessing(entries, job.baselineSeq ?? 0, snapshot, job.path)
          const feed = buildProcessFeed(entries, job.baselineSeq ?? 0, job.path, feedCacheRef.current)
          const stopped = analysis.stopReason === 'aborted' || analysis.stopReason === 'interrupted'
            || analysis.stopReason === 'forked' || analysis.stopReason === 'blocked'
          const live = analysis.turnEnded === true
            ? false
            : analysis.promptSeen === true && (analysis.started === true || snapshot.running === true) ? true : null
          let failureDetail = ''
          for (let index = feed.length - 1; index >= 0; index -= 1) {
            const item = feed[index]
            if (item.kind === 'error' && typeof item.text === 'string' && item.text !== '') {
              failureDetail = item.text
              break
            }
          }
          setView((current) => ({
            ...current,
            percent: Math.max(current.percent, analysis.percent),
            stage: analysis.stage,
            feed,
            live,
            error: current.error ?? (analysis.failure === true
              ? (failureDetail !== '' ? failureDetail : t('process.failed'))
              : stopped ? t('process.stoppedHint') : null),
          }))
          if (analysis.promptSeen && analysis.started && analysis.turnEnded && !finished.current && endTimer.current === 0) {
            endTimer.current = window.setTimeout(() => {
              if (finished.current) return
              setView((current) => current.error === null
                ? { ...current, error: t('process.publishedSlow') }
                : current)
            }, 8000)
          }
        }
        // The reasoning stream publishes many times per second. Rebuilding the
        // transcript scans the retained event window, so coalesce bursts into a
        // readable ~8 fps instead of running the scan once per frame.
        let timer = 0
        const schedule = () => {
          if (timer !== 0) return
          timer = window.setTimeout(() => {
            timer = 0
            update()
          }, 120)
        }
        const unsubscribeEvents = binding.eventSource.subscribe(schedule)
        const unsubscribeSession = binding.session.subscribe(schedule)
        update()
        return () => {
          if (timer !== 0) window.clearTimeout(timer)
          unsubscribeEvents()
          unsubscribeSession()
        }
      }, [job.binding, job.baselineSeq, job.path, t])

      useEffect(() => (
        () => {
          if (endTimer.current !== 0) window.clearTimeout(endTimer.current)
        }
      ), [])

      useEffect(() => {
        if (job.binding === undefined || !Array.isArray(job.baselinePapers)) return undefined
        const baseline = new Map(job.baselinePapers.map((paper) => [paper.id, paper.updatedAt]))
        const controller = new AbortController()
        let timer = 0
        let doneTimer = 0
        const poll = async () => {
          if (finished.current) return
          try {
            const data = await getJson(`${API}/library`, controller.signal)
            const papers = Array.isArray(data?.papers) ? data.papers : []
            const startedAt = startedAtRef.current - 10000
            const found = papers.find((paper) => {
              if (baseline.get(paper.id) === paper.updatedAt) return false
              const updated = Date.parse(paper.updatedAt)
              return Number.isNaN(updated) || updated >= startedAt
            })
            if (found !== undefined && !finished.current) {
              finished.current = true
              if (timer !== 0) window.clearInterval(timer)
              if (endTimer.current !== 0) window.clearTimeout(endTimer.current)
              setView((current) => ({ ...current, percent: 100, stage: 'process.ready', error: null, live: false }))
              doneTimer = window.setTimeout(() => onDone(found.id), 650)
            }
          } catch (error) {
            if (controller.signal.aborted || isAbort(error)) return
          }
        }
        void poll()
        timer = window.setInterval(() => { void poll() }, 1400)
        const timeout = window.setTimeout(() => {
          if (finished.current) return
          setView((current) => current.error === null ? { ...current, error: t('process.timeout') } : current)
        }, 15 * 60 * 1000)
        return () => {
          controller.abort()
          window.clearInterval(timer)
          window.clearTimeout(timeout)
          if (doneTimer !== 0) window.clearTimeout(doneTimer)
        }
      }, [job.binding, job.baselinePapers, onDone, t])

      useEffect(() => () => {
        try {
          job.reference?.release()
        } catch {
          // The reference may already have been released by a session teardown.
        }
      }, [job.reference])

      const percent = Math.min(100, Math.max(4, Math.round(view.percent)))
      const stageLabel = view.error !== null ? t('process.failed') : t(view.stage)
      const elapsedText = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`
      return h('div', { className: 'dpr-shell dpr-processing' },
        onClose !== undefined && h('div', { className: 'dpr-processingExit' }, h('button', { type: 'button', className: 'dpr-closeButton', onClick: onClose }, h(BackIcon), h('span', null, t('overlay.back')))),
        h('div', { className: 'dpr-processingHero' },
          h('p', { className: 'dpr-eyebrow' }, t('reader.bilingual')),
          h('h1', { className: 'dpr-processingTitle' }, t('process.title')),
          h('p', { className: 'dpr-processingSubtitle' }, t('process.subtitle')),
          h('p', { className: 'dpr-processingNote' }, t('process.backgroundNote')),
        ),
        h('div', { className: 'dpr-progressCard' },
          h('div', { className: 'dpr-progressFile' },
            h('span', { className: 'dpr-paneTitle' }, t('process.file')),
            h('span', null, job.fileName ?? job.path ?? ''),
          ),
          h('div', { className: 'dpr-progressHead' },
            h('span', { className: view.error !== null ? 'dpr-progressError' : 'dpr-progressStage' }, stageLabel),
            h('span', { className: 'dpr-progressPercent' }, view.stage === 'process.translating' && view.error === null ? t('process.translatingShort') : `${percent}%`),
          ),
          h('div', {
            className: view.error !== null ? 'dpr-progressTrack isError' : view.stage === 'process.translating' ? 'dpr-progressTrack isWorking' : 'dpr-progressTrack',
            role: 'progressbar',
            'aria-label': stageLabel,
            'aria-valuemin': 0,
            'aria-valuemax': 100,
            'aria-valuenow': percent,
          }, h('span', { className: 'dpr-progressFill', style: { width: `${percent}%` } })),
          h(ProcessFeed, {
            t,
            items: view.error === null ? (view.feed ?? []) : (view.feed ?? []).filter((item) => item.kind !== 'error'),
            live: view.live,
          }),
          view.error !== null
            ? h('div', { className: 'dpr-progressErrorBox', role: 'alert' },
              h('p', null, view.error),
              h('p', { className: 'dpr-progressErrorHint' }, t('process.retryHint')),
              h('button', { type: 'button', className: 'dpr-button', onClick: onBack }, t('process.back')),
            )
            : h('div', { className: 'dpr-progressFoot' },
              h('span', { className: 'dpr-progressLive' }, view.stage === 'process.uploaded' ? t('process.waiting') : stageLabel),
              h('span', { className: 'dpr-progressElapsed' }, t('process.elapsed', { time: elapsedText })),
              job.path !== undefined && h('code', { className: 'dpr-progressPath' }, job.path),
            ),
        ),
      )
    }

    function DeleteDialog({ t, paper, busy, error, onCancel, onConfirm }) {
      return h('div', { className: 'dpr-deleteBackdrop', onClick: busy ? undefined : onCancel },
        h('section', { className: 'dpr-deleteDialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'dpr-delete-title', onClick: (event) => event.stopPropagation() },
          h('p', { className: 'dpr-askEyebrow' }, t('index.library')),
          h('h2', { id: 'dpr-delete-title', className: 'dpr-deleteTitle' }, t('index.deleteTitle')),
          h('p', { className: 'dpr-deleteBody' }, t('index.deleteBody')),
          h('p', { className: 'dpr-deleteName' }, paperTitlePair(paper).en),
          error !== null && h('p', { className: 'dpr-deleteError', role: 'alert' }, t('index.deleteError', { message: error })),
          h('div', { className: 'dpr-deleteActions' },
            h('button', { type: 'button', className: 'dpr-deleteCancel', onClick: onCancel, disabled: busy }, t('index.deleteCancel')),
            h('button', { type: 'button', className: 'dpr-deleteConfirm', onClick: onConfirm, disabled: busy }, busy ? '…' : t('index.deleteConfirm')),
          ),
        ),
      )
    }

    function PaperReaderPage({ t, sessions, uiWorkspace, standalone = false, onClose }) {
      const translate = typeof t === 'function' ? t : fallbackT
      const pageRef = useRef(null)
      const [library, setLibrary] = useState({ status: 'loading', papers: [], error: undefined })
      const [refreshKey, setRefreshKey] = useState(0)
      const [selectedId, setSelectedId] = useState(null)
      const [deleteTarget, setDeleteTarget] = useState(null)
      const [deleteBusy, setDeleteBusy] = useState(false)
      const [deleteError, setDeleteError] = useState(null)
      const [paperState, setPaperState] = useState({ status: 'idle', id: null })
      const [paperKey, setPaperKey] = useState(0)
      const [job, setJob] = useState(null)

      useEffect(() => {
        const controller = new AbortController()
        setLibrary((current) => ({ ...current, status: 'loading', error: undefined }))
        getJson(`${API}/library`, controller.signal)
          .then((payload) => {
            if (controller.signal.aborted) return
            const papers = Array.isArray(payload?.papers) ? payload.papers.filter(libraryEntryShape) : []
            setLibrary({ status: 'ready', papers, error: undefined })
          })
          .catch((error) => {
            if (controller.signal.aborted || isAbort(error)) return
            setLibrary((current) => ({
              status: current.papers.length > 0 ? 'stale' : 'error',
              papers: current.papers,
              error: error instanceof Error ? error.message : String(error),
            }))
          })
        return () => controller.abort()
      }, [refreshKey])

      useEffect(() => {
        if (selectedId === null) {
          setPaperState({ status: 'idle', id: null })
          return undefined
        }
        const controller = new AbortController()
        setPaperState({ status: 'loading', id: selectedId })
        getJson(`${API}/paper/${encodeURIComponent(selectedId)}`, controller.signal)
          .then((payload) => {
            if (controller.signal.aborted) return
            setPaperState({ status: 'ready', id: selectedId, paper: paperFromPayload(payload) })
          })
          .catch((error) => {
            if (controller.signal.aborted || isAbort(error)) return
            setPaperState({
              status: 'error',
              id: selectedId,
              error: error instanceof Error ? error.message : String(error),
            })
          })
        return () => controller.abort()
      }, [selectedId, paperKey])

      // Draft editions are filled by the import conversation after the first
      // publish. Poll only while the document is marked draft; the effect
      // stops as soon as the final publish flips the status to complete.
      const draftStatus = paperState.status === 'ready' ? paperState.paper?.translation?.status : undefined
      useEffect(() => {
        if (paperState.status !== 'ready' || draftStatus !== 'draft') return undefined
        const id = paperState.id
        let cancelled = false
        let inflight = false
        const tick = async () => {
          if (inflight) return
          inflight = true
          try {
            const payload = await getJson(`${API}/paper/${encodeURIComponent(id)}`)
            if (cancelled) return
            const paper = paperFromPayload(payload)
            setPaperState((current) => {
              if (current.status !== 'ready' || current.id !== id) return current
              if (current.paper?.updatedAt === paper.updatedAt) return current
              return { ...current, paper }
            })
          } catch {
            // A transient fetch failure is retried on the next tick.
          } finally {
            inflight = false
          }
        }
        const timer = window.setInterval(tick, 3000)
        return () => {
          cancelled = true
          window.clearInterval(timer)
        }
      }, [paperState.status, paperState.id, draftStatus])

      useEffect(() => {
        const target = pageRef.current
        if (target === null) return
        target.scrollTo({ top: 0, behavior: 'auto' })
      }, [selectedId])

      useEffect(() => {
        const target = pageRef.current?.querySelector('[data-dpr-focus]')
        if (target !== null && target !== undefined && typeof target.focus === 'function') {
          target.focus({ preventScroll: true })
        }
      }, [selectedId, paperState.status, library.status])

      useEffect(() => {
        if (selectedId !== null) return
        const onFocus = () => setRefreshKey((key) => key + 1)
        window.addEventListener('focus', onFocus)
        return () => window.removeEventListener('focus', onFocus)
      }, [selectedId])

      const openPaper = useCallback((id) => {
        setSelectedId(id)
        setPaperState({ status: 'loading', id })
        setPaperKey((key) => key + 1)
      }, [])

      const goLibrary = useCallback(() => {
        setSelectedId(null)
        setPaperState({ status: 'idle', id: null })
        setRefreshKey((key) => key + 1)
      }, [])

      const refreshLibrary = useCallback(() => {
        setRefreshKey((key) => key + 1)
      }, [])

      const requestDelete = useCallback((paper) => {
        setDeleteTarget(paper)
        setDeleteError(null)
      }, [])

      const confirmDelete = useCallback(async () => {
        if (deleteTarget === null || deleteBusy) return
        setDeleteBusy(true)
        setDeleteError(null)
        try {
          const response = await fetch(`${API}/delete`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ id: deleteTarget.id }),
          })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          if (selectedId === deleteTarget.id) {
            setSelectedId(null)
            setPaperState({ status: 'idle', id: null })
          }
          setDeleteTarget(null)
          setRefreshKey((key) => key + 1)
        } catch (error) {
          setDeleteError(error instanceof Error ? error.message : String(error))
        } finally {
          setDeleteBusy(false)
        }
      }, [deleteBusy, deleteTarget, selectedId])

      const refreshPaper = useCallback(() => {
        setPaperState((current) => ({ status: 'loading', id: current.id }))
        setPaperKey((key) => key + 1)
      }, [])

      const startProcessing = useCallback(async (upload) => {
        if (typeof upload?.path !== 'string' || typeof upload?.inboxDir !== 'string') {
          setJob({
            status: 'error',
            fileName: upload?.name ?? '',
            message: translate('process.failed'),
          })
          return
        }
        pageRef.current?.scrollTo({ top: 0, behavior: 'auto' })
        setJob({
          status: 'starting',
          fileName: upload.name,
          path: upload.path,
          percent: 8,
        })
        const previousId = sessions === undefined ? undefined : resolveSessionId(sessions)
        let reference
        let sessionId
        try {
          sessionId = await createImportSession(sessions, previousId, translate)
          reference = sessions.retain(sessionId, { source: 'gateway' })
          await withTimeout(
            reference.ready,
            IMPORT_SESSION_TIMEOUT_MS,
            translate('process.sessionOpenTimeout'),
          )
          const binding = reference.binding
          const baselineSeq = highestEventSeq(binding.eventSource.getSnapshot().entries)
          const baselinePapers = library.papers.map((paper) => ({ id: paper.id, updatedAt: paper.updatedAt }))
          const prompt = processingPrompt(upload.path)
          setJob({
            status: 'running',
            fileName: upload.name,
            path: upload.path,
            percent: 16,
            reference,
            binding,
            baselineSeq,
            baselinePapers,
            sessionId,
          })
          await binding.session.prompt([{ type: 'text', text: prompt }], 'queue')
          if (previousId !== undefined && previousId !== sessionId) {
            try { uiWorkspace.openSession(previousId) } catch {}
          }
          setJob((current) => current !== null && current.status === 'running'
            ? { ...current, percent: 20 }
            : current)
        } catch (error) {
          console.warn('[paper-reader] import start failed:', error)
          try {
            reference?.release()
          } catch {
            // The session may have closed while the prompt was rejected.
          }
          if (previousId !== undefined && uiWorkspace !== undefined) {
            try { uiWorkspace.openSession(previousId) } catch {}
          }
          setJob({
            status: 'error',
            fileName: upload.name,
            path: upload.path,
            message: error instanceof Error ? error.message : String(error),
          })
        }
      }, [library.papers, sessions, translate, uiWorkspace])

      const finishJob = useCallback((paperId) => {
        setJob(null)
        setSelectedId(paperId)
        setPaperState({ status: 'loading', id: paperId })
        setPaperKey((key) => key + 1)
        setRefreshKey((key) => key + 1)
      }, [])

      const leaveJob = useCallback(() => {
        setJob(null)
        setRefreshKey((key) => key + 1)
      }, [])

      let content
      if (job !== null) {
        content = h(ProcessingView, {
          t: translate,
          job,
          onDone: finishJob,
          onBack: leaveJob,
          onClose,
        })
      } else if (selectedId === null) {
        if (library.status === 'loading' && library.papers.length === 0) {
          content = h(LibrarySkeleton, { t: translate, onClose })
        } else if (library.status === 'error' && library.papers.length === 0) {
          content = h('div', { className: 'dpr-shell' },
            h(Masthead, { t: translate, onRefresh: refreshLibrary, refreshing: false, onClose }),
            h(ErrorBox, {
              t: translate,
              title: translate('reader.libraryErrorTitle'),
              body: translate('reader.libraryError'),
              onRetry: refreshLibrary,
            }),
          )
        } else {
          content = h(LibraryView, { t: translate, state: library, onOpen: openPaper, onRefresh: refreshLibrary, onUploaded: startProcessing, onClose, onRequestDelete: requestDelete })
        }
      } else {
        content = h(ReaderView, {
          t: translate,
          state: paperState.id === selectedId ? { ...paperState, id: selectedId } : { status: 'loading', id: selectedId },
          onBack: goLibrary,
          onRefresh: refreshPaper,
          onClose,
          sessions,
        })
      }

      return h('div', { className: standalone ? 'dpr-page dpr-pageOverlay' : 'dpr-page', ref: pageRef },
        h('span', { id: 'dpr-page-top' }),
        h('style', null, CSS),
        content,
        deleteTarget !== null && h(DeleteDialog, {
          t: translate,
          paper: deleteTarget,
          busy: deleteBusy,
          error: deleteError,
          onCancel: () => { if (!deleteBusy) { setDeleteTarget(null); setDeleteError(null) } },
          onConfirm: () => { void confirmDelete() },
        }),
      )
    }

    function SessionBridge({ sessionId }) {
      useEffect(() => {
        const id = typeof sessionId === 'string' && sessionId !== '' ? sessionId : null
        if (id !== null) activeSessionId = id
        return () => {
          if (id !== null && activeSessionId === id) activeSessionId = null
        }
      }, [sessionId])
      return h('span', { hidden: true, 'aria-hidden': true })
    }

    function PaperReaderEntry() {
      useEffect(() => {
        setOverlayOpen(true)
      }, [])
      return null
    }

    function PaperReaderOverlay({ t, sessions, uiWorkspace, onClose }) {
      const open = useOverlayOpen()
      if (!open) return null
      return h('div', { className: 'dpr-overlayRoot' },
        h(PaperReaderPage, { t, sessions, uiWorkspace, standalone: true, onClose }),
      )
    }

    function PanelIcon({ size = 18, active = false }) {
      const icon = h(Mark, { size })
      return h('span', { style: { display: 'inline-flex', color: active ? 'var(--dsw-alias-brand-primary)' : 'currentColor' } }, icon)
    }

    return {
      name: 'paper-reader',
      inject: ['slots', 'locale', 'sessions', 'layout', 'uiWorkspace'],
      apply(ctx) {
        ctx.effect(
          () => ctx.locale.register(NS, { en, zh }),
          'paper-reader: dictionaries',
        )
        const t = ctx.locale.bind(NS)
        const closeOverlay = () => {
          setOverlayOpen(false)
          ctx.layout.selectPanel(null)
        }
        const Entry = (props) => h(PaperReaderEntry, { ...props })
        const Overlay = (props) => h(PaperReaderOverlay, {
          ...props,
          t: props.t ?? t,
          sessions: ctx.sessions,
          uiWorkspace: ctx.uiWorkspace,
          onClose: closeOverlay,
        })

        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: 'paper-reader',
          locale: NS,
        }, Entry))

        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'paper-reader-overlay',
          order: 100,
        }, Overlay))

        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: 'paper-reader',
          order: 10,
          label: () => t('panel'),
          locale: NS,
        }, PanelIcon))

        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: 'paper-reader-session-bridge',
          order: 100,
        }, SessionBridge))
      },
    }
  },
})
