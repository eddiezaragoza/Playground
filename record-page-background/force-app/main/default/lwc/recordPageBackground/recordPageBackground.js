import { LightningElement, api } from "lwc";
import { ShowToastEvent } from "lightning/platformShowToastEvent";
import canEditBackground from "@salesforce/customPermission/Page_Background_Admin";
import getSettings from "@salesforce/apex/PageBackgroundController.getSettings";
import saveSettings from "@salesforce/apex/PageBackgroundController.saveSettings";
import uploadImage from "@salesforce/apex/PageBackgroundController.uploadImage";

/*
 * Global CSS that makes the Lightning page shell transparent so the fixed layer shows
 * through. These class names are Salesforce internals (unsupported, may change in any
 * release). The <style> element lives inside this component, so it is removed with it,
 * and its media attribute is "not all" whenever this page is not the one on screen.
 */
export const SHELL_CSS = `
html, body, .desktop.container, .oneCenterStage, .forceBrandBand, .slds-brand-band,
.slds-template__container, .oneRecordHomeFlexipage2Wrapper, one-record-home-flexipage2,
.viewport, .oneContent, .windowViewMode-normal, .windowViewMode-maximized,
.oneConsoleTabset .tabContent, .workspaceManager, .split-right {
  background: transparent !important;
}
.forceBrandBand::before, .forceBrandBand::after,
.slds-brand-band::before, .slds-brand-band::after {
  background: none !important;
  background-image: none !important;
}
`;

const DEFAULT_COLOR = "#0B0F0C";
const DEFAULT_MATRIX_COLOR = "#00FF41";
const HEAD_COLOR = "#E8FFE8";
const HEX = /^#[0-9a-f]{6}$/i;
const SAFE_URL = /^(https:\/\/[^\s"'()<>\\]+|\/[^/\s"'()<>\\][^\s"'()<>\\]*)$/;
const EFFECTS = ["Color", "Image", "Matrix"];
const IMAGE_TYPES = /\.(png|jpe?g|gif|webp)$/i;
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
const GLYPH_SIZE = 16;
// Half-width katakana (U+FF66-U+FF9D) plus digits: the classic code rain set.
const GLYPHS = (() => {
  let s = "0123456789";
  for (let c = 0xff66; c <= 0xff9d; c++) {
    s += String.fromCharCode(c);
  }
  return s;
})();
const SWATCHES = [
  "#0B0F0C",
  "#000000",
  "#16325C",
  "#1B5297",
  "#0176D3",
  "#2E844A",
  "#7526E3",
  "#BA0517",
  "#DD7A01",
  "#F3F3F3"
];

function hexOr(value, fallback) {
  return typeof value === "string" && HEX.test(value.trim())
    ? value.trim().toUpperCase()
    : fallback;
}

function clamp(value, low, high, fallback) {
  const n = parseInt(value, 10);
  return Number.isNaN(n) ? fallback : Math.max(low, Math.min(high, n));
}

function present(value) {
  return value !== null && value !== undefined && value !== "";
}

function hexToRgba(hex, alpha) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function errorMessage(err) {
  return (
    (err && err.body && err.body.message) ||
    (err && err.message) ||
    "Something went wrong."
  );
}

export default class RecordPageBackground extends LightningElement {
  @api recordId;
  @api objectApiName;

  // Lightning App Builder defaults (String / Integer only on record pages)
  @api effect = "Color";
  @api color = DEFAULT_COLOR;
  @api imageUrl;
  @api matrixColor = DEFAULT_MATRIX_COLOR;
  @api matrixSpeed = 20;
  @api matrixOpacity = 100;

  saved = null; // settings saved from the Edit background panel (override defaults)
  draft = null; // unsaved edits while the panel is open (live preview)
  panelOpen = false;
  busy = false;
  errorText = "";

  styleEl;
  observer;
  rafId;
  active = false;
  reducedMotion = false;
  matrixState;
  boundVisibility;
  boundResize;

  // ---------- lifecycle ----------

  connectedCallback() {
    this.boundVisibility = () => this.syncAnimation();
    this.boundResize = () => this.resetMatrix();
    document.addEventListener("visibilitychange", this.boundVisibility);
    window.addEventListener("resize", this.boundResize);
    this.loadSettings();
  }

  renderedCallback() {
    if (this.isPreview) {
      return;
    }
    if (!this.styleEl && this.refs.styleHost) {
      this.styleEl = document.createElement("style");
      this.styleEl.textContent = SHELL_CSS;
      this.styleEl.media = "not all";
      this.refs.styleHost.appendChild(this.styleEl);
      this.reducedMotion = Boolean(
        window.matchMedia &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
      );
      if (typeof window.IntersectionObserver === "function") {
        this.observer = new window.IntersectionObserver((entries) => {
          const entry = entries[entries.length - 1];
          this.setActive(Boolean(entry && entry.isIntersecting));
        });
        this.observer.observe(this.refs.layer);
      } else {
        this.setActive(true);
      }
    }
    this.syncAnimation();
  }

  disconnectedCallback() {
    document.removeEventListener("visibilitychange", this.boundVisibility);
    window.removeEventListener("resize", this.boundResize);
    if (this.observer) {
      this.observer.disconnect();
      this.observer = undefined;
    }
    this.stopMatrix();
    this.styleEl = undefined;
    this.active = false;
  }

  async loadSettings() {
    if (!this.objectApiName) {
      return;
    }
    try {
      const result = await getSettings({ objectApiName: this.objectApiName });
      this.saved = result || null;
    } catch {
      // No class access or no saved row: keep the App Builder defaults.
      this.saved = null;
    }
  }

  // ---------- effective settings ----------

  get settings() {
    const src = this.draft || this.saved || {};
    const pick = (key, fallback) => (present(src[key]) ? src[key] : fallback);
    const effect = EFFECTS.includes(pick("effect", this.effect))
      ? pick("effect", this.effect)
      : "Color";
    const hasOverrideImage =
      present(src.resolvedImageUrl) ||
      present(src.imageUrl) ||
      present(src.imageVersionId);
    const image = hasOverrideImage
      ? src.resolvedImageUrl || src.imageUrl
      : this.imageUrl;
    return {
      effect,
      color: hexOr(pick("color", this.color), DEFAULT_COLOR),
      image:
        typeof image === "string" && SAFE_URL.test(image.trim())
          ? image.trim()
          : null,
      matrixColor: hexOr(
        pick("matrixColor", this.matrixColor),
        DEFAULT_MATRIX_COLOR
      ),
      matrixSpeed: clamp(pick("matrixSpeed", this.matrixSpeed), 5, 60, 20),
      matrixOpacity: clamp(
        pick("matrixOpacity", this.matrixOpacity),
        10,
        100,
        100
      )
    };
  }

  get isPreview() {
    return !this.recordId;
  }

  get isLive() {
    return !this.isPreview;
  }

  get isMatrix() {
    return this.settings.effect === "Matrix";
  }

  get layerStyle() {
    const s = this.settings;
    let css = `background-color: ${s.color};`;
    if (s.effect === "Image" && s.image) {
      const safe = s.image.replace(/"/g, "%22");
      css += ` background-image: url("${safe}");`;
    }
    return css;
  }

  get canvasStyle() {
    return `opacity: ${this.settings.matrixOpacity / 100};`;
  }

  get previewText() {
    const s = this.settings;
    return `Page background: ${s.effect}${s.effect === "Color" ? " " + s.color : ""}`;
  }

  get previewSwatchStyle() {
    return this.layerStyle;
  }

  // ---------- visibility / activation ----------

  setActive(on) {
    this.active = on;
    if (this.styleEl) {
      this.styleEl.media = on ? "all" : "not all";
    }
    this.syncAnimation();
  }

  syncAnimation() {
    const canvas = this.refs && this.refs.canvas;
    if (this.active && this.isMatrix && canvas && !document.hidden) {
      this.startMatrix(canvas);
    } else {
      this.stopMatrix();
    }
  }

  // ---------- Matrix code rain ----------

  startMatrix(canvas) {
    if (
      this.rafId ||
      (this.matrixState &&
        this.matrixState.canvas === canvas &&
        this.reducedMotion)
    ) {
      return;
    }
    this.setupMatrix(canvas);
    if (this.reducedMotion) {
      // One static frame, no animation.
      for (let i = 0; i < 60; i++) {
        this.drawFrame();
      }
      return;
    }
    let last = 0;
    const loop = (t) => {
      // eslint-disable-next-line @lwc/lwc/no-async-operation
      this.rafId = window.requestAnimationFrame(loop);
      const frameMs = 1000 / this.settings.matrixSpeed;
      if (t - last < frameMs) {
        return;
      }
      last = t;
      this.drawFrame();
    };
    // eslint-disable-next-line @lwc/lwc/no-async-operation
    this.rafId = window.requestAnimationFrame(loop);
  }

  stopMatrix() {
    if (this.rafId) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = undefined;
    }
    if (!this.isMatrix) {
      this.matrixState = undefined;
    }
  }

  resetMatrix() {
    if (this.matrixState) {
      this.matrixState = undefined;
      this.stopMatrix();
      this.syncAnimation();
    }
  }

  setupMatrix(canvas) {
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }
    const width = window.innerWidth || 1280;
    const height = window.innerHeight || 800;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const columns = Math.ceil(width / GLYPH_SIZE);
    this.matrixState = {
      canvas,
      ctx,
      width,
      height,
      rows: Math.ceil(height / GLYPH_SIZE),
      drops: Array.from({ length: columns }, () =>
        Math.floor(Math.random() * -40)
      ),
      heads: new Array(columns).fill("")
    };
  }

  drawGlyph(ctx, glyph, x, y) {
    // Mirrored characters, as in the film.
    ctx.save();
    ctx.translate(x + GLYPH_SIZE, y);
    ctx.scale(-1, 1);
    ctx.fillText(glyph, 0, 0);
    ctx.restore();
  }

  drawFrame() {
    const st = this.matrixState;
    if (!st) {
      return;
    }
    const { ctx, drops, heads } = st;
    const s = this.settings;
    // Fade everything a little toward the page color: this leaves the trail.
    ctx.fillStyle = hexToRgba(s.color, 0.1);
    ctx.fillRect(0, 0, st.width, st.height);
    ctx.font = `${GLYPH_SIZE}px "MS Gothic", "Osaka", monospace`;
    ctx.textBaseline = "top";
    for (let i = 0; i < drops.length; i++) {
      const y = drops[i];
      const x = i * GLYPH_SIZE;
      if (y > 0 && heads[i]) {
        // Repaint the previous head in the trail color.
        ctx.fillStyle = s.matrixColor;
        this.drawGlyph(ctx, heads[i], x, (y - 1) * GLYPH_SIZE);
      }
      if (y >= 0) {
        const glyph = GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
        ctx.fillStyle = HEAD_COLOR;
        this.drawGlyph(ctx, glyph, x, y * GLYPH_SIZE);
        heads[i] = glyph;
      }
      if (y > st.rows && Math.random() > 0.975) {
        drops[i] = Math.floor(Math.random() * -20);
        heads[i] = "";
      } else {
        drops[i] = y + 1;
      }
    }
  }

  // ---------- admin panel ----------

  get canEdit() {
    return this.isLive && Boolean(canEditBackground);
  }

  get swatches() {
    const current = this.draft ? hexOr(this.draft.color, "") : "";
    return SWATCHES.map((hex) => ({
      hex,
      style: `background-color: ${hex};`,
      className:
        "swatch slds-m-right_x-small slds-m-bottom_x-small" +
        (hex === current ? " swatch_selected" : ""),
      label: `Use ${hex}`
    }));
  }

  get effectOptions() {
    return EFFECTS.map((e) => ({ label: e, value: e }));
  }

  get draftEffect() {
    return this.settings.effect;
  }

  get draftColor() {
    return this.settings.color;
  }

  get draftMatrixColor() {
    return this.settings.matrixColor;
  }

  get draftMatrixSpeed() {
    return this.settings.matrixSpeed;
  }

  get draftMatrixOpacity() {
    return this.settings.matrixOpacity;
  }

  get draftImageUrl() {
    return (this.draft && this.draft.imageUrl) || "";
  }

  get draftImagePreview() {
    return this.settings.image;
  }

  get showImageOptions() {
    return this.draftEffect === "Image";
  }

  get showMatrixOptions() {
    return this.draftEffect === "Matrix";
  }

  get hasError() {
    return Boolean(this.errorText);
  }

  openPanel() {
    const s = this.settings;
    const src = this.saved || {};
    this.draft = {
      effect: s.effect,
      color: s.color,
      imageUrl: present(src.imageVersionId)
        ? ""
        : src.imageUrl || this.imageUrl || "",
      imageVersionId: src.imageVersionId || null,
      resolvedImageUrl:
        src.resolvedImageUrl || src.imageUrl || this.imageUrl || "",
      matrixColor: s.matrixColor,
      matrixSpeed: s.matrixSpeed,
      matrixOpacity: s.matrixOpacity
    };
    this.errorText = "";
    this.panelOpen = true;
  }

  closePanel() {
    this.panelOpen = false;
    this.draft = null;
    this.errorText = "";
  }

  updateDraft(changes) {
    this.draft = { ...this.draft, ...changes };
  }

  valueOf(event) {
    return event.detail && event.detail.value !== undefined
      ? event.detail.value
      : event.target.value;
  }

  handleEffect(event) {
    this.updateDraft({ effect: this.valueOf(event) });
  }

  handleSwatch(event) {
    this.updateDraft({ color: event.currentTarget.dataset.swatch });
  }

  handleColor(event) {
    const value = this.valueOf(event);
    if (HEX.test(value || "")) {
      this.updateDraft({ color: value.toUpperCase() });
    }
  }

  handleMatrixColor(event) {
    const value = this.valueOf(event);
    if (HEX.test(value || "")) {
      this.updateDraft({ matrixColor: value.toUpperCase() });
    }
  }

  handleMatrixSpeed(event) {
    this.updateDraft({ matrixSpeed: clamp(this.valueOf(event), 5, 60, 20) });
  }

  handleMatrixOpacity(event) {
    this.updateDraft({
      matrixOpacity: clamp(this.valueOf(event), 10, 100, 100)
    });
  }

  handleImageUrl(event) {
    const value = (this.valueOf(event) || "").trim();
    this.updateDraft({
      imageUrl: value,
      imageVersionId: null,
      resolvedImageUrl: value
    });
  }

  handleDragOver(event) {
    event.preventDefault();
  }

  handleDrop(event) {
    event.preventDefault();
    const files = event.dataTransfer && event.dataTransfer.files;
    if (files && files.length) {
      this.uploadFile(files[0]);
    }
  }

  handleFilePick(event) {
    const files =
      (event.detail && event.detail.files) ||
      (event.target && event.target.files);
    if (files && files.length) {
      this.uploadFile(files[0]);
    }
  }

  uploadFile(file) {
    this.errorText = "";
    if (!IMAGE_TYPES.test(file.name || "")) {
      this.errorText = "Choose a PNG, JPG, GIF or WebP image.";
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      this.errorText =
        "Images can be at most 2 MB. For a larger file, upload it to Files or a static resource and paste its address.";
      return;
    }
    this.busy = true;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const base64Data = String(reader.result).split(",")[1] || "";
        const result = await uploadImage({ fileName: file.name, base64Data });
        this.updateDraft({
          effect: "Image",
          imageUrl: "",
          imageVersionId: result.versionId,
          resolvedImageUrl: result.url
        });
      } catch (e) {
        this.errorText = errorMessage(e);
      } finally {
        this.busy = false;
      }
    };
    reader.onerror = () => {
      this.busy = false;
      this.errorText = "The file could not be read.";
    };
    reader.readAsDataURL(file);
  }

  async handleSave() {
    this.busy = true;
    this.errorText = "";
    const d = this.draft;
    const payload = {
      effect: d.effect,
      color: d.color,
      imageUrl: d.imageVersionId ? null : d.imageUrl || null,
      imageVersionId: d.imageVersionId || null,
      matrixColor: d.matrixColor,
      matrixSpeed: d.matrixSpeed,
      matrixOpacity: d.matrixOpacity
    };
    try {
      const result = await saveSettings({
        objectApiName: this.objectApiName,
        settingsJson: JSON.stringify(payload)
      });
      this.saved = {
        ...payload,
        resolvedImageUrl: d.resolvedImageUrl,
        ...result
      };
      this.closePanel();
      this.dispatchEvent(
        new ShowToastEvent({
          title: "Background saved",
          message: `Saved for every ${this.objectApiName} record page that uses this component.`,
          variant: "success"
        })
      );
    } catch (e) {
      this.errorText = errorMessage(e);
    } finally {
      this.busy = false;
    }
  }
}
