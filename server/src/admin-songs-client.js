  const CIAS_RE = /^CIAS\s*-\s*/i;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  const overlayAdd = $("#overlay-add");
  const overlayEdit = $("#overlay-edit");
  const overlayPreview = $("#overlay-preview");
  const homeFlash = $("#home-flash");
  const summary = $("#home-summary");

  let activeEditor = null;
  let previewState = null;

  // ---------- utilidades ----------
  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (k === "class") node.className = v;
        else if (k === "text") node.textContent = v;
        else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
        else if (v !== undefined && v !== null) node.setAttribute(k, v);
      }
    }
    for (const child of children || []) node.append(child);
    return node;
  }

  function cloneModel(model) {
    return {
      lyrics: model.lyrics,
      twoColumns: Boolean(model.twoColumns),
      rawOriginal: model.rawOriginal,
      dirty: Boolean(model.dirty),
      centered: Boolean(model.centered),
      extras: (model.extras || []).map((ex) => Object.assign({}, ex)),
    };
  }

  function cloneSublines(rows) {
    return (rows || []).map((row) => {
      if (row.type === "block") return Object.assign({}, row);
      return Object.assign({}, row, {
        extras: (row.extras || []).map((ex) => Object.assign({}, ex)),
      });
    });
  }

  function pad(n) { return String(n).padStart(2, "0"); }

  async function api(path, options) {
    const opts = Object.assign({ credentials: "same-origin", headers: {} }, options || {});
    if (opts.body !== undefined) {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(opts.body);
    }
    let response;
    try {
      response = await fetch(path, opts);
    } catch {
      throw new Error("Sem conexão com o servidor. Verifique a internet e tente de novo.");
    }
    if (response.status === 401 || (response.redirected && response.url.includes("/login"))) {
      window.location.href = "/login";
      throw new Error("Sessão expirada. Faça login novamente.");
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const msg = (data.errors && data.errors.join(" ")) || data.error || ("Erro " + response.status);
      throw new Error(msg);
    }
    return data;
  }

  function showFlash(node, text, kind) {
    if (!text) { node.hidden = true; node.textContent = ""; return; }
    node.hidden = false;
    node.className = "flash " + (kind || "notice");
    node.textContent = text;
  }

  function updateBodyLock() {
    const anyOpen = $$(".overlay").some((o) => !o.hidden);
    document.body.classList.toggle("modal-open", anyOpen);
  }

  function openOverlay(node) { node.hidden = false; updateBodyLock(); }
  function closeOverlay(node) { node.hidden = true; updateBodyLock(); }

  const askConfirm = (options) =>
    window.adminConfirm ? window.adminConfirm(options) : Promise.resolve(false);

  const editors = [];
  let stanzaScreen = null;

  const EXTRA_KIND_LABELS = {
    text: "2ª Voz",
    repeat: "Repetição",
    voice: "Voz",
    block: "Bloco",
  };

  const QUICK_REPEATS = ["(2X)", "(3X)", "(4X)", "(5X)"];
  const QUICK_VOICES = ["(H)", "(M)", "(S)", "(V)", "(SERVAS)", "(VARÕES)", "(TODOS)"];

  // ---------- renderização fiel ao Electron (cards e prévia) ----------
  function renderSongLine(line) {
    const trimmed = line.trim();
    const isChorus = isChorusLabel(trimmed);
    const isRepeat = isRepeatMarker(trimmed);
    const isInstrumental = isInstrumentalLine(trimmed);
    const lineSpan = el("span", { class: isChorus || isRepeat || isInstrumental ? "projected-song-marker" : "" });
    if (isInstrumental) lineSpan.append(el("span", { class: "projected-instrument-note", "aria-hidden": "true", text: "♪" }));
    line.split(/(\[[HMTSV]\]|\([^()\r\n]+\))/gi).filter(Boolean).forEach((segment) => {
      const isVoice = isVoiceMarkerSegment(segment);
      const isInlineRepeat = !isVoice && isInlineRepeatSegment(segment);
      const isParenthetical = !isVoice && !isInlineRepeat && /^\([^()\r\n]+\)$/.test(segment.trim());
      const finalLabel = !isVoice && !isInlineRepeat && !isParenthetical ? /^(\s*)(FINAL\s*:?)(.*)$/i.exec(segment) : null;
      if (isVoice) lineSpan.append(el("span", { class: "song-voice-marker", text: segment }));
      else if (isInlineRepeat) lineSpan.append(el("span", { class: "song-repeat-marker", text: segment }));
      else if (finalLabel) {
        if (finalLabel[1]) lineSpan.append(document.createTextNode(finalLabel[1]));
        lineSpan.append(el("span", { class: "projected-song-final-label", text: finalLabel[2] }));
        if (finalLabel[3]) lineSpan.append(document.createTextNode(finalLabel[3]));
      } else if (isParenthetical) lineSpan.append(el("span", { class: "song-parenthetical-highlight", text: segment }));
      else lineSpan.append(document.createTextNode(segment));
    });
    if (isInstrumental) lineSpan.append(el("span", { class: "projected-instrument-note", "aria-hidden": "true", text: "♪" }));
    return lineSpan;
  }

  function renderSongText(text) {
    const lines = normalizeSongText(text).replace(/(?:\r?\n)+$/, "").split("\n");
    const isChorus = lines.some(isChorusLabel);
    const columns = songColumnRows(lines);
    if (columns) {
      const wrapper = el("span", { class: "song-text-lines song-columns" + (isChorus ? " is-chorus" : "") });
      columns.forEach((row) => {
        if (row.right === null) {
          wrapper.append(el("span", { class: "song-column-span" }, [renderSongLine(row.left)]));
        } else {
          wrapper.append(el("span", { class: "song-column-left" }, [renderSongLine(row.left)]));
          wrapper.append(el("span", { class: "song-column-right" }, [renderSongLine(row.right)]));
        }
      });
      return wrapper;
    }
    const wrapper = el("span", { class: "song-text-lines" + (isChorus ? " is-chorus" : "") });
    lines.forEach((line, index) => {
      if (index > 0) wrapper.append(el("br"));
      wrapper.append(renderSongLine(line));
    });
    return wrapper;
  }

  // ---------- editor de estrofes (cards somente leitura em desktop e celular) ----------
  function createEditor(root, mode) {
    const editor = {
      root,
      mode,
      originalNumber: null,
      number: $("[data-field=number]", root),
      title: $("[data-field=title]", root),
      cias: $("[data-field=cias]", root),
      flash: $("[data-flash]", root),
      list: $("[data-stanzas]", root),
      pastePanel: $("[data-paste-panel]", root),
      pasteText: $("[data-paste-text]", root),
      centerAllBtn: $("[data-act=center-all]", root),
      undoCenterAllBtn: $("[data-act=undo-center-all]", root),
      centerAllUndo: null,
      dirty: false,
    };

    function markDirty() { editor.dirty = true; }

    function clearCenterAllUndo() {
      editor.centerAllUndo = null;
      if (editor.undoCenterAllBtn) editor.undoCenterAllBtn.hidden = true;
    }

    function syncReadonly(card) {
      const box = $(".stanza-readonly", card);
      if (!box) return;
      const model = card._model;
      const fullText = model ? serializeStanzaModel(model) : "";
      const empty = !fullText.trim();
      box.textContent = "";
      if (empty) {
        box.textContent = "Estrofe vazia — clique em Editar estrofe";
      } else {
        box.append(renderSongText(fullText));
      }
      box.classList.toggle("is-empty", empty);
      const twoColsBadge = $("[data-two-cols-badge]", card);
      if (twoColsBadge) twoColsBadge.hidden = !(model && model.twoColumns);
    }

    function renumber() {
      const cards = $$(".stanza", editor.list);
      cards.forEach((card, index) => {
        $(".stanza-label", card).textContent = "Estrofe " + (index + 1);
        $("[data-act=up]", card).disabled = index === 0;
        $("[data-act=down]", card).disabled = index === cards.length - 1;
        $("[data-act=remove]", card).disabled = cards.length === 1;
      });
    }

    function addStanza(text, insertAfterCard, initialModel) {
      const model = initialModel ? cloneModel(initialModel) : parseStanzaToModel(text || "");

      const readonly = el("div", {
        class: "stanza-readonly",
        role: "button",
        tabindex: "0",
        "aria-label": "Editar estrofe",
      });

      const card = el("div", { class: "stanza" }, [
        el("div", { class: "stanza-head" }, [
          el("div", { class: "stanza-title-wrap" }, [
            el("span", { class: "stanza-label" }),
            el("span", { class: "stanza-badge", "data-two-cols-badge": "", text: "2 colunas", hidden: "" }),
          ]),
          el("div", { class: "stanza-tools" }, [
            el("button", { type: "button", class: "icon-btn stanza-edit-btn", "data-act": "edit-stanza", text: "✎ Editar estrofe" }),
            el("button", { type: "button", class: "icon-btn", "data-act": "dup", title: "Duplicar estrofe", text: "Duplicar" }),
            el("button", { type: "button", class: "icon-btn", "data-act": "up", title: "Mover para cima", text: "↑" }),
            el("button", { type: "button", class: "icon-btn", "data-act": "down", title: "Mover para baixo", text: "↓" }),
            el("button", { type: "button", class: "icon-btn danger-btn", "data-act": "remove", title: "Remover estrofe", text: "Remover" }),
          ]),
        ]),
        readonly,
      ]);

      card._model = model;
      card._syncVisuals = () => syncReadonly(card);

      if (insertAfterCard && insertAfterCard.parentNode === editor.list) insertAfterCard.after(card);
      else editor.list.append(card);

      const openModal = () => {
        if (stanzaScreen) stanzaScreen.open(editor, card, { isNew: false });
      };
      readonly.addEventListener("click", openModal);
      readonly.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openModal(); }
      });

      card.addEventListener("click", async (event) => {
        const btn = event.target.closest("button[data-act]");
        if (!btn) return;
        const act = btn.dataset.act;
        if (act === "edit-stanza") { openModal(); return; }
        if (act === "up" && card.previousElementSibling) card.previousElementSibling.before(card);
        else if (act === "down" && card.nextElementSibling) card.nextElementSibling.after(card);
        else if (act === "dup") {
          const serialized = serializeStanzaModel(card._model);
          const copy = addStanza(serialized, card);
          copy._model.dirty = true;
          clearCenterAllUndo();
          markDirty();
          renumber();
          return;
        } else if (act === "remove") {
          if ($$(".stanza", editor.list).length <= 1) return;
          if (serializeStanzaModel(card._model).trim()) {
            const label = $(".stanza-label", card).textContent || "esta estrofe";
            const ok = await askConfirm({ title: "Remover estrofe?", message: "A " + label.toLowerCase() + " será removida deste louvor.", confirmLabel: "Remover estrofe", cancelLabel: "Manter estrofe", variant: "danger" });
            if (!ok) return;
            if (!card.isConnected) return;
          }
          card.remove();
          clearCenterAllUndo();
          markDirty();
          renumber();
          return;
        }
        clearCenterAllUndo();
        markDirty();
        renumber();
      });

      syncReadonly(card);
      return card;
    }

    editor.setStanzas = function (stanzas) {
      editor.list.textContent = "";
      clearCenterAllUndo();
      const items = stanzas && stanzas.length ? stanzas : [""];
      items.forEach((text) => addStanza(text));
      renumber();
    };

    editor.getStanzas = function () {
      return $$(".stanza", editor.list)
        .map((card) => serializeStanzaModel(card._model))
        .filter((text) => text.trim().length > 0);
    };

    editor.addEmptyStanza = function () {
      const card = addStanza("");
      renumber();
      clearCenterAllUndo();
      markDirty();
      card.scrollIntoView({ block: "nearest", behavior: "smooth" });
      if (stanzaScreen) {
        stanzaScreen.open(editor, card, { isNew: true });
      }
    };

    editor.renumber = renumber;
    editor.clearCenterAllUndo = clearCenterAllUndo;
    editor.syncReadonlyAll = function () { $$(".stanza", editor.list).forEach(syncReadonly); };
    editor.syncReadonlyCard = syncReadonly;

    editor.reset = function (values) {
      editor.originalNumber = values.originalNumber ?? null;
      editor.number.value = values.number ?? "";
      editor.title.value = values.title ?? "";
      editor.cias.checked = CIAS_RE.test(editor.title.value.trim());
      editor.setStanzas(values.stanzas || [""]);
      editor.pastePanel.hidden = true;
      editor.pasteText.value = "";
      showFlash(editor.flash, "", "notice");
      editor.dirty = false;
    };

    editor.payload = function () {
      return {
        number: editor.number.value.trim(),
        title: editor.title.value.trim().replace(/\s+/g, " "),
        stanzas: editor.getStanzas(),
      };
    };

    editor.validate = function () {
      const data = editor.payload();
      const errors = [];
      if (!/^\d{1,4}$/.test(data.number)) errors.push("Informe o número do louvor (0 a 9999).");
      if (!data.title || /^(CIAS\s*-)?\s*$/i.test(data.title)) errors.push("Informe o título.");
      if (data.stanzas.length === 0) errors.push("Informe pelo menos uma estrofe.");
      const emptyCount = $$(".stanza", editor.list).filter((card) => !serializeStanzaModel(card._model).trim()).length;
      if (emptyCount && data.stanzas.length) errors.push("Há " + emptyCount + " estrofe(s) vazia(s). Preencha ou remova.");
      return errors;
    };

    // Botão "Centralizar todas" e "Desfazer"
    if (editor.centerAllBtn) {
      editor.centerAllBtn.addEventListener("click", () => {
        const cards = $$(".stanza", editor.list);
        editor.centerAllUndo = cards.map((card) => cloneModel(card._model));
        cards.forEach((card) => {
          card._model = centerStanzaModel(card._model);
          card._syncVisuals();
        });
        if (editor.undoCenterAllBtn) editor.undoCenterAllBtn.hidden = false;
        markDirty();
      });
    }
    if (editor.undoCenterAllBtn) {
      editor.undoCenterAllBtn.addEventListener("click", () => {
        if (!editor.centerAllUndo) return;
        const cards = $$(".stanza", editor.list);
        cards.forEach((card, idx) => {
          if (editor.centerAllUndo[idx]) {
            card._model = editor.centerAllUndo[idx];
            card._syncVisuals();
          }
        });
        clearCenterAllUndo();
      });
    }

    // Toggle CIAS
    editor.cias.addEventListener("change", () => {
      const rest = editor.title.value.trim().replace(/^(?:CIAS\s*-\s*)+/i, "").trim();
      editor.title.value = editor.cias.checked ? ("CIAS - " + rest).trimEnd() + (rest ? "" : " ") : rest;
      markDirty();
      editor.title.focus();
      const end = editor.title.value.length;
      editor.title.setSelectionRange(end, end);
    });
    editor.title.addEventListener("input", () => {
      editor.cias.checked = CIAS_RE.test(editor.title.value.trim());
      markDirty();
    });
    editor.number.addEventListener("input", markDirty);

    $("[data-act=add-stanza]", root).addEventListener("click", () => editor.addEmptyStanza());

    // Colar letra inteira
    $("[data-act=paste-toggle]", root).addEventListener("click", () => {
      editor.pastePanel.hidden = !editor.pastePanel.hidden;
      if (!editor.pastePanel.hidden) editor.pasteText.focus();
    });
    $("[data-act=paste-cancel]", root).addEventListener("click", () => { editor.pastePanel.hidden = true; });
    $("[data-act=paste-apply]", root).addEventListener("click", async () => {
      const raw = editor.pasteText.value.replace(/\r\n?/g, "\n");
      let parts;
      if (/^[ \t]*---[ \t]*$/m.test(raw)) {
        parts = raw.split(/^[ \t]*---[ \t]*$/m);
      } else {
        parts = raw.split(/\n[ \t]*\n+/);
      }
      parts = parts.map((p) => cleanStanzaText(p)).filter((p) => p.trim().length > 0);
      if (!parts.length) { editor.pasteText.focus(); return; }
      const hasText = $$(".stanza", editor.list).some((c) => serializeStanzaModel(c._model).trim());
      if (hasText) {
        const ok = await askConfirm({ title: "Substituir estrofes?", message: "As estrofes já digitadas serão trocadas pela letra colada, dividida em " + parts.length + " estrofe(s).", confirmLabel: "Substituir", cancelLabel: "Manter as atuais", variant: "warning" });
        if (!ok) return;
      }
      editor.setStanzas(parts);
      $$(".stanza", editor.list).forEach((c) => { c._model.dirty = true; });
      markDirty();
      editor.pastePanel.hidden = true;
      editor.pasteText.value = "";
    });

    const scope = root.closest(".overlay") || root;
    $$("[data-act=preview]", scope).forEach((b) => b.addEventListener("click", () => {
      if (mode === "edit" && $("#edit-editor-panel").hidden) return;
      openPreview(editor);
    }));
    $$("[data-act=save]", scope).forEach((b) => b.addEventListener("click", () => {
      if (mode === "edit" && $("#edit-editor-panel").hidden) return;
      saveEditor(editor, b);
    }));

    return editor;
  }

  // ---------- modal centralizado de edição de estrofe por sublinhas ----------
  stanzaScreen = (function () {
    const overlay = $("#overlay-stanza");
    if (!overlay) return null;
    const title = $("#stanza-edit-title");
    const sublinesBox = $("#stanza-sublines");
    const centerBtn = $("#stanza-edit-center");
    const undoBtn = $("#stanza-edit-undo");
    const twoColsCheck = $("#stanza-edit-two-cols");
    const addSublineBtn = $("#stanza-add-subline");
    const addBlockToggle = $("#stanza-add-block-toggle");
    const blockPicker = $("#stanza-block-picker");
    const btnCancel = $("#stanza-edit-cancel");
    const btnDone = $("#stanza-edit-done");
    const btnClose = $("#stanza-edit-close");

    let state = null;

    function syncHeaderControls() {
      if (!state) return;
      if (centerBtn) centerBtn.classList.toggle("is-active", Boolean(state.centered));
      if (undoBtn) undoBtn.hidden = !state.undoSnapshot;
      if (twoColsCheck) twoColsCheck.checked = Boolean(state.twoColumns);
    }

    function focusInput(selector, cursorPos) {
      requestAnimationFrame(() => {
        const node = $(selector, sublinesBox);
        if (!node) return;
        node.focus();
        if (typeof node.setSelectionRange === "function") {
          const pos = cursorPos === "end" ? node.value.length : (typeof cursorPos === "number" ? cursorPos : node.value.length);
          node.setSelectionRange(pos, pos);
        }
      });
    }

    function addExtraToRow(row, presetText, kind, shouldFocus) {
      const pos = state.popoverPos || "end";
      const afterWord = pos === "mid" ? String(state.popoverAfterWord || "").trim() : "";
      const extra = {
        id: createExtraId(),
        text: presetText || "",
        kind: kind || "text",
        position: pos,
        afterWord,
        trailingPunct: "",
      };
      row.extras.push(extra);
      state.dirty = true;
      state.undoSnapshot = null;
      state.openPopoverRowId = null;
      state.popoverPos = "end";
      state.popoverAfterWord = "";
      renderSublines();
      if (shouldFocus) focusInput('input[data-extra-id="' + extra.id + '"]', "end");
    }

    function badgeLabelFor(ex) {
      const base = EXTRA_KIND_LABELS[ex.kind] || "2ª Voz";
      if (ex.position === "start") return base + " · Início";
      if (ex.position === "mid") return base + " · Meio";
      return base;
    }

    function renderPopover(row, lineNumber) {
      const pop = el("div", { class: "subline-popover" });
      const head = el("div", { class: "subline-popover-head" }, [
        el("span", { text: "Adicionar à frente da linha " + lineNumber + ":" }),
        el("button", {
          type: "button",
          class: "subline-popover-close",
          "aria-label": "Fechar opções",
          text: "×",
          onclick: () => {
            state.openPopoverRowId = null;
            renderSublines();
          },
        }),
      ]);

      const row1 = el("div", { class: "subline-popover-row" }, [
        el("button", {
          type: "button",
          class: "pop-btn kind-text",
          text: "✎ 2ª Voz / Texto livre",
          onclick: () => addExtraToRow(row, "", "text", true),
        }),
      ]);
      QUICK_REPEATS.forEach((rep) => {
        row1.append(el("button", {
          type: "button",
          class: "pop-btn kind-repeat",
          "data-marker": rep,
          text: rep,
          onclick: () => addExtraToRow(row, rep, "repeat", false),
        }));
      });
      row1.append(el("button", {
        type: "button",
        class: "pop-btn kind-repeat",
        text: "Outro Nx",
        onclick: () => addExtraToRow(row, "", "repeat", true),
      }));

      const row2 = el("div", { class: "subline-popover-row" });
      QUICK_VOICES.forEach((voice) => {
        row2.append(el("button", {
          type: "button",
          class: "pop-btn kind-voice",
          "data-marker": voice,
          text: voice,
          onclick: () => addExtraToRow(row, voice, "voice", false),
        }));
      });

      const posBar = el("div", { class: "pop-pos-bar" }, [el("span", { text: "Posição:" })]);
      [["end", "Fim"], ["start", "Início"], ["mid", "Meio"]].forEach(([val, label]) => {
        posBar.append(el("button", {
          type: "button",
          class: "pop-pos-btn" + (state.popoverPos === val ? " is-active" : ""),
          text: label,
          onclick: () => {
            state.popoverPos = val;
            renderSublines();
          },
        }));
      });
      if (state.popoverPos === "mid") {
        const wordInput = el("input", {
          type: "text",
          class: "pop-word-input",
          placeholder: "Após a palavra...",
          spellcheck: "false",
        });
        wordInput.value = state.popoverAfterWord || "";
        wordInput.addEventListener("input", () => { state.popoverAfterWord = wordInput.value; });
        posBar.append(wordInput);
      }

      pop.append(head, row1, row2, posBar);
      return pop;
    }

    function removeLyricSubline(row) {
      if (!state) return null;
      const index = state.rows.indexOf(row);
      if (index < 0 || row.type !== "lyric") return null;

      state.undoSnapshot = {
        rows: cloneSublines(state.rows),
        twoColumns: state.twoColumns,
        centered: state.centered,
        dirty: state.dirty,
      };
      let target = row;
      const lyricRows = state.rows.filter((r) => r.type === "lyric");
      if (lyricRows.length <= 1) {
        row.text = "";
        row.extras = [];
      } else {
        const current = lyricRows.indexOf(row);
        target = lyricRows[current + 1] || lyricRows[current - 1];
        state.rows.splice(index, 1);
      }
      state.openPopoverRowId = null;
      state.popoverPos = "end";
      state.popoverAfterWord = "";
      state.editingPosExtraId = null;
      state.dirty = true;
      renderSublines();
      return target;
    }

    function createTrashIcon() {
      const ns = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(ns, "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("width", "17");
      svg.setAttribute("height", "17");
      svg.setAttribute("fill", "none");
      svg.setAttribute("stroke", "currentColor");
      svg.setAttribute("stroke-width", "1.8");
      svg.setAttribute("stroke-linecap", "round");
      svg.setAttribute("stroke-linejoin", "round");
      svg.setAttribute("aria-hidden", "true");
      svg.setAttribute("focusable", "false");
      const path = document.createElementNS(ns, "path");
      path.setAttribute("d", "M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m5 4v6m4-6v6");
      svg.append(path);
      return svg;
    }

    function renderSublines() {
      if (!state) return;
      syncHeaderControls();
      sublinesBox.textContent = "";

      if (!state.rows.length) {
        state.rows.push({ id: createSublineId(), type: "lyric", text: "", extras: [] });
      }

      let lyricNum = 0;

      state.rows.forEach((row, rowIndex) => {
        if (row.type === "block") {
          const blockKind = row.kind || "block";
          const tagLabel = blockKind === "voice" ? "VOZ" : (blockKind === "text" ? "EXTRA" : "BLOCO");
          const blockInput = el("input", {
            type: "text",
            class: "subline-block-input",
            "data-block-id": row.id,
            spellcheck: "false",
            placeholder: "Ex.: CORO, BIS, FINAL:, INSTRUMENTOS",
          });
          blockInput.value = row.text || "";
          blockInput.addEventListener("input", () => {
            row.text = blockInput.value;
            state.dirty = true;
            state.undoSnapshot = null;
            syncHeaderControls();
          });
          blockInput.addEventListener("blur", () => {
            const raw = blockInput.value.trim();
            if (!raw) return;
            const classified = classifyExtra(raw, row.kind);
            if (classified.text && classified.text !== row.text) {
              row.text = classified.text;
              row.kind = classified.kind;
              renderSublines();
            }
          });
          const delBtn = el("button", {
            type: "button",
            class: "subline-extra-del",
            title: "Remover linha de bloco",
            "aria-label": "Remover linha de bloco",
            text: "×",
            onclick: () => {
              state.rows.splice(rowIndex, 1);
              state.dirty = true;
              state.undoSnapshot = null;
              renderSublines();
            },
          });
          sublinesBox.append(el("div", { class: "subline-block-row block-kind-" + blockKind }, [
            el("span", { class: "subline-block-tag", text: tagLabel }),
            blockInput,
            delBtn,
          ]));
          return;
        }

        lyricNum += 1;
        const currentLyricNum = lyricNum;
        const input = el("input", {
          type: "text",
          class: "subline-input" + (state.centered ? " is-centered" : ""),
          "data-row-id": row.id,
          spellcheck: "false",
          placeholder: "Digite a sublinha da letra",
        });
        input.value = row.text || "";

        input.addEventListener("input", () => {
          row.text = input.value;
          state.dirty = true;
          state.undoSnapshot = null;
          syncHeaderControls();
        });

        input.addEventListener("keydown", (event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            const start = typeof input.selectionStart === "number" ? input.selectionStart : input.value.length;
            const end = typeof input.selectionEnd === "number" ? input.selectionEnd : start;
            const before = input.value.slice(0, start);
            const after = input.value.slice(end);
            row.text = before;
            const nextRow = { id: createSublineId(), type: "lyric", text: after, extras: [] };
            state.rows.splice(rowIndex + 1, 0, nextRow);
            state.dirty = true;
            state.undoSnapshot = null;
            renderSublines();
            focusInput('input[data-row-id="' + nextRow.id + '"]', 0);
          } else if (event.key === "Backspace" && input.value === "" && (!row.extras || row.extras.length === 0)) {
            const lyricRows = state.rows.filter((r) => r.type === "lyric");
            if (lyricRows.length <= 1) return;
            event.preventDefault();
            let prevLyric = null;
            for (let j = rowIndex - 1; j >= 0; j -= 1) {
              if (state.rows[j].type === "lyric") { prevLyric = state.rows[j]; break; }
            }
            let nextLyric = null;
            for (let j = rowIndex + 1; j < state.rows.length; j += 1) {
              if (state.rows[j].type === "lyric") { nextLyric = state.rows[j]; break; }
            }
            state.rows.splice(rowIndex, 1);
            state.dirty = true;
            state.undoSnapshot = null;
            renderSublines();
            const target = prevLyric || nextLyric;
            if (target) focusInput('input[data-row-id="' + target.id + '"]', "end");
          } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            const allInputs = $$("input.subline-input", sublinesBox);
            const idx = allInputs.indexOf(input);
            const target = event.key === "ArrowUp" ? allInputs[idx - 1] : allInputs[idx + 1];
            if (target) {
              event.preventDefault();
              target.focus();
            }
          }
        });

        input.addEventListener("paste", (event) => {
          const text = event.clipboardData ? event.clipboardData.getData("text") : "";
          if (!text || !/[\r\n]/.test(text)) return;
          event.preventDefault();
          const lines = text.replace(/\r\n?/g, "\n").split("\n");
          const start = typeof input.selectionStart === "number" ? input.selectionStart : input.value.length;
          const end = typeof input.selectionEnd === "number" ? input.selectionEnd : start;
          const before = input.value.slice(0, start);
          const after = input.value.slice(end);
          row.text = before + lines[0];
          const inserted = [];
          for (let k = 1; k < lines.length; k += 1) {
            const isLast = k === lines.length - 1;
            inserted.push({
              id: createSublineId(),
              type: "lyric",
              text: isLast ? lines[k] + after : lines[k],
              extras: [],
            });
          }
          state.rows.splice(rowIndex + 1, 0, ...inserted);
          state.dirty = true;
          state.undoSnapshot = null;
          renderSublines();
          const last = inserted[inserted.length - 1];
          if (last) focusInput('input[data-row-id="' + last.id + '"]', "end");
        });

        const isPopOpen = state.openPopoverRowId === row.id;
        const plusBtn = el("button", {
          type: "button",
          class: "subline-plus-btn" + (isPopOpen ? " is-open" : ""),
          title: "Adicionar extra / 2ª voz à frente da linha " + currentLyricNum,
          "aria-label": "Adicionar extra na linha " + currentLyricNum,
          text: "+",
          onclick: () => {
            state.openPopoverRowId = isPopOpen ? null : row.id;
            state.popoverPos = "end";
            state.popoverAfterWord = "";
            renderSublines();
          },
        });

        const extrasCell = el("div", { class: "subline-extras-cell" });

        (row.extras || []).forEach((ex, exIdx) => {
          const exInput = el("input", {
            type: "text",
            class: "subline-extra-input",
            "data-extra-id": ex.id,
            spellcheck: "false",
            placeholder: ex.kind === "repeat" ? "Ex.: 6X ou 2X NO FINAL" : "Digite a 2ª voz / texto livre...",
          });
          exInput.value = ex.text || "";
          exInput.addEventListener("input", () => {
            ex.text = exInput.value;
            state.dirty = true;
            state.undoSnapshot = null;
            syncHeaderControls();
          });
          exInput.addEventListener("blur", () => {
            const raw = exInput.value.trim();
            if (!raw) return;
            const classified = classifyExtra(raw, ex.kind);
            if (classified.text && (classified.text !== ex.text || classified.kind !== ex.kind)) {
              ex.text = classified.text;
              ex.kind = classified.kind;
              renderSublines();
            }
          });
          exInput.addEventListener("keydown", (event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              exInput.blur();
            }
          });

          const badge = el("button", {
            type: "button",
            class: "subline-extra-badge",
            title: "Clique para ajustar a posição (Fim / Início / Meio)",
            text: badgeLabelFor(ex),
            onclick: () => {
              state.editingPosExtraId = state.editingPosExtraId === ex.id ? null : ex.id;
              renderSublines();
            },
          });

          const delBtn = el("button", {
            type: "button",
            class: "subline-extra-del",
            title: "Remover extra",
            "aria-label": "Remover extra",
            text: "×",
            onclick: () => {
              row.extras.splice(exIdx, 1);
              if (state.editingPosExtraId === ex.id) state.editingPosExtraId = null;
              state.dirty = true;
              state.undoSnapshot = null;
              renderSublines();
            },
          });

          extrasCell.append(el("div", { class: "subline-extra-item extra-kind-" + (ex.kind || "text") }, [
            exInput,
            badge,
            delBtn,
          ]));

          if (state.editingPosExtraId === ex.id) {
            const posSelect = el("select", { "aria-label": "Posição na linha" }, [
              el("option", { value: "end", text: "Fim da linha" }),
              el("option", { value: "start", text: "Início da linha" }),
              el("option", { value: "mid", text: "Meio da linha" }),
            ]);
            posSelect.value = ex.position || "end";
            posSelect.addEventListener("change", () => {
              ex.position = posSelect.value;
              if (ex.position !== "mid") ex.afterWord = "";
              state.dirty = true;
              renderSublines();
            });
            const posRow = el("div", { class: "subline-extra-pos-row" }, [
              el("span", { text: "Posição:" }),
              posSelect,
            ]);
            if (ex.position === "mid") {
              const wInp = el("input", { type: "text", placeholder: "Após a palavra...", spellcheck: "false" });
              wInp.value = ex.afterWord || "";
              wInp.addEventListener("input", () => {
                ex.afterWord = wInp.value;
                state.dirty = true;
              });
              posRow.append(wInp);
            }
            extrasCell.append(posRow);
          }
        });

        if (isPopOpen) {
          extrasCell.append(renderPopover(row, currentLyricNum));
        }

        const removeLineBtn = el("button", {
          type: "button",
          class: "subline-remove-btn",
          title: "Remover sublinha",
          "aria-label": "Remover linha " + currentLyricNum,
          onclick: (event) => {
            if (event && event.detail > 1) return;
            const target = removeLyricSubline(row);
            if (!target) return;
            const targetInput = $$(".subline-input", sublinesBox).find((node) => node.getAttribute("data-row-id") === target.id);
            const nextButton = targetInput && $(".subline-remove-btn", targetInput.parentElement);
            if (nextButton) nextButton.focus({ preventScroll: true });
          },
        }, [createTrashIcon()]);
        removeLineBtn.addEventListener("mousedown", (event) => event.preventDefault());

        sublinesBox.append(el("div", { class: "subline-row" }, [
          el("span", { class: "subline-num", text: String(currentLyricNum) }),
          input,
          plusBtn,
          extrasCell,
          removeLineBtn,
        ]));
      });
    }

    if (centerBtn) {
      centerBtn.addEventListener("click", () => {
        if (!state) return;
        state.undoSnapshot = {
          rows: cloneSublines(state.rows),
          twoColumns: state.twoColumns,
          centered: state.centered,
        };
        state.rows.forEach((row) => {
          if (row.type === "lyric") row.text = cleanStanzaLine(row.text || "", false);
        });
        state.twoColumns = false;
        state.centered = true;
        state.dirty = true;
        renderSublines();
      });
    }

    if (undoBtn) {
      undoBtn.addEventListener("click", () => {
        if (!state || !state.undoSnapshot) return;
        state.rows = cloneSublines(state.undoSnapshot.rows);
        state.twoColumns = state.undoSnapshot.twoColumns;
        state.centered = state.undoSnapshot.centered;
        if (state.undoSnapshot.dirty !== undefined) state.dirty = state.undoSnapshot.dirty;
        state.openPopoverRowId = null;
        state.editingPosExtraId = null;
        state.undoSnapshot = null;
        renderSublines();
      });
    }

    if (twoColsCheck) {
      twoColsCheck.addEventListener("change", () => {
        if (!state) return;
        state.twoColumns = twoColsCheck.checked;
        if (state.twoColumns) state.centered = false;
        state.dirty = true;
        state.undoSnapshot = null;
        renderSublines();
      });
    }

    if (addSublineBtn) {
      addSublineBtn.addEventListener("click", () => {
        if (!state) return;
        const nextRow = { id: createSublineId(), type: "lyric", text: "", extras: [] };
        state.rows.push(nextRow);
        state.dirty = true;
        state.undoSnapshot = null;
        renderSublines();
        focusInput('input[data-row-id="' + nextRow.id + '"]', 0);
      });
    }

    if (addBlockToggle && blockPicker) {
      addBlockToggle.addEventListener("click", () => {
        blockPicker.hidden = !blockPicker.hidden;
      });
      $$("[data-block-marker]", blockPicker).forEach((btn) => {
        btn.addEventListener("click", () => {
          if (!state) return;
          const marker = btn.dataset.blockMarker;
          const classified = classifyExtra(marker, "block");
          const blockRow = {
            id: createSublineId(),
            type: "block",
            text: classified.text,
            kind: classified.kind,
            blankBefore: false,
          };
          if (/^CORO/i.test(classified.text) && (!state.rows.length || state.rows[0].type !== "block")) {
            state.rows.unshift(blockRow);
          } else {
            state.rows.push(blockRow);
          }
          state.dirty = true;
          state.undoSnapshot = null;
          blockPicker.hidden = true;
          renderSublines();
        });
      });
    }

    function open(editor, card, options) {
      const label = ($(".stanza-label", card) || {}).textContent || "Estrofe";
      title.textContent = "Editando " + label;
      const model = card._model || parseStanzaToModel("");
      state = {
        editor,
        card,
        isNew: Boolean(options && options.isNew),
        rows: modelToSublines(model),
        twoColumns: Boolean(model.twoColumns),
        centered: Boolean(model.centered),
        rawOriginal: model.rawOriginal,
        dirty: false,
        undoSnapshot: null,
        openPopoverRowId: null,
        popoverPos: "end",
        popoverAfterWord: "",
        editingPosExtraId: null,
      };
      if (blockPicker) blockPicker.hidden = true;
      renderSublines();
      openOverlay(overlay);
      const firstLyric = state.rows.find((r) => r.type === "lyric");
      if (firstLyric) focusInput('input[data-row-id="' + firstLyric.id + '"]', "end");
    }

    function close(commit) {
      if (!state) return;
      const { editor, card, isNew } = state;
      if (commit && state.dirty) {
        card._model = sublinesToModel(state.rows, {
          twoColumns: state.twoColumns,
          centered: state.centered,
          rawOriginal: state.rawOriginal,
          dirty: true,
        });
        editor.dirty = true;
        if (editor.clearCenterAllUndo) editor.clearCenterAllUndo();
        editor.syncReadonlyCard(card);
      } else if (!commit && isNew && !serializeStanzaModel(card._model).trim() && $$(".stanza", editor.list).length > 1) {
        card.remove();
        if (editor.renumber) editor.renumber();
      }
      state = null;
      if (blockPicker) blockPicker.hidden = true;
      closeOverlay(overlay);
      if (card.isConnected) {
        const editBtn = $("[data-act=edit-stanza]", card);
        if (editBtn) editBtn.focus();
      }
    }

    btnDone.addEventListener("click", () => close(true));
    btnCancel.addEventListener("click", () => close(false));
    btnClose.addEventListener("click", () => close(false));
    overlay.addEventListener("mousedown", (event) => {
      if (event.target === overlay) close(false);
    });

    return {
      open,
      cancel: () => {
        if (state && state.openPopoverRowId) {
          state.openPopoverRowId = null;
          renderSublines();
          return;
        }
        close(false);
      },
      isOpen: () => Boolean(state) && !overlay.hidden,
    };
  })();

  // ---------- prévia da projeção ----------
  function projectionTitle(number, title) {
    const clean = (title || "").trim().replace(/\s+/g, " ");
    if (!clean) return "(sem título)";
    if (CIAS_RE.test(clean)) return clean;
    if (!/^\d{1,4}$/.test(String(number).trim())) return clean;
    return pad(Number(number)) + " - " + clean;
  }

  const previewTitle = $("#preview-title");
  const previewBody = $("#preview-body");
  const previewIndicator = $("#preview-indicator");
  const previewEnd = $("#preview-end");
  const previewPrev = $("#preview-prev");
  const previewNext = $("#preview-next");

  function renderPreview() {
    const { stanzas, index, number, title } = previewState;
    previewTitle.textContent = projectionTitle(number, title);
    previewBody.textContent = "";
    previewBody.append(renderSongText(stanzas[index] || ""));
    previewIndicator.textContent = "Estrofe " + (index + 1) + " de " + stanzas.length;
    previewEnd.hidden = index !== stanzas.length - 1;
    previewPrev.disabled = index === 0;
    previewNext.disabled = index === stanzas.length - 1;
    fitPreviewText();
  }

  function fitPreviewText() {
    let size = 7.5;
    previewBody.style.fontSize = size + "cqh";
    let guard = 0;
    while (guard < 40 && size > 2.5 && (previewBody.scrollHeight > previewBody.clientHeight + 1 || previewBody.scrollWidth > previewBody.clientWidth + 1)) {
      size -= 0.25;
      previewBody.style.fontSize = size + "cqh";
      guard += 1;
    }
  }

  function openPreview(editor) {
    const data = editor.payload();
    const stanzas = data.stanzas.length ? data.stanzas : ["(nenhuma estrofe preenchida)"];
    previewState = { stanzas, index: 0, number: data.number, title: data.title, returnFocus: document.activeElement };
    openOverlay(overlayPreview);
    renderPreview();
    $("#preview-close").focus();
  }

  function closePreview() {
    closeOverlay(overlayPreview);
    const target = previewState && previewState.returnFocus;
    previewState = null;
    if (target && typeof target.focus === "function") target.focus();
  }

  function movePreview(delta) {
    if (!previewState) return;
    const next = previewState.index + delta;
    if (next < 0 || next >= previewState.stanzas.length) return;
    previewState.index = next;
    renderPreview();
  }

  previewPrev.addEventListener("click", () => movePreview(-1));
  previewNext.addEventListener("click", () => movePreview(1));
  $("#preview-close").addEventListener("click", closePreview);
  overlayPreview.addEventListener("mousedown", (event) => { if (event.target === overlayPreview) closePreview(); });
  window.addEventListener("resize", () => { if (previewState) fitPreviewText(); });

  // ---------- salvar / excluir ----------
  async function refreshSummary() {
    try {
      const data = await api("/admin/api/songs/next-number");
      summary.textContent = data.total + " louvores cadastrados · próximo número livre: " + data.nextNumber + " · versão dos dados: " + data.version;
      const versionLabel = $("#header-version");
      if (versionLabel) versionLabel.textContent = "Versão dos dados: " + data.version;
      return data;
    } catch {
      return null;
    }
  }

  function songLabel(song) {
    return CIAS_RE.test(song.title) ? song.number + " · " + song.title : "Louvor " + song.number + " · " + song.title;
  }

  async function saveEditor(editor, button) {
    const errors = editor.validate();
    if (errors.length) { showFlash(editor.flash, errors.join(" "), "error"); return; }
    const data = editor.payload();
    button.disabled = true;
    try {
      let result;
      if (editor.mode === "create") {
        result = await api("/admin/api/songs", { method: "POST", body: data });
        closeOverlay(overlayAdd);
        showFlash(homeFlash, songLabel(result.song) + " criado com " + result.song.stanzas.length + " estrofe(s). Versão dos dados: " + result.version + ".", "ok");
      } else {
        result = await api("/admin/api/songs/" + editor.originalNumber, { method: "PUT", body: data });
        closeOverlay(overlayEdit);
        showFlash(homeFlash, songLabel(result.song) + " salvo com " + result.song.stanzas.length + " estrofe(s). Versão dos dados: " + result.version + ".", "ok");
      }
      editor.dirty = false;
      refreshSummary();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (error) {
      showFlash(editor.flash, error.message, "error");
      editor.flash.scrollIntoView({ block: "nearest" });
    } finally {
      button.disabled = false;
    }
  }

  // ---------- Adicionar ----------
  const addEditor = createEditor($("#editor-add"), "create"); editors.push(addEditor);

  async function openAdd() {
    homeFlash.hidden = true;
    addEditor.reset({ number: "", title: "", stanzas: [""] });
    openOverlay(overlayAdd);
    activeEditor = addEditor;
    try {
      const data = await api("/admin/api/songs/next-number");
      if (!addEditor.number.value) addEditor.number.value = String(data.nextNumber);
      addEditor.dirty = false;
    } catch (error) {
      showFlash(addEditor.flash, error.message, "error");
    }
    addEditor.title.focus();
  }

  async function closeAdd() {
    if (addEditor.dirty) {
      const ok = await askConfirm({ title: "Descartar alterações?", message: "O louvor que está sendo cadastrado ainda não foi salvo. Se descartar, o que foi digitado será perdido.", confirmLabel: "Descartar", cancelLabel: "Continuar editando", variant: "warning" });
      if (!ok) return;
    }
    closeOverlay(overlayAdd);
    activeEditor = null;
  }

  $("#btn-add").addEventListener("click", openAdd);
  $$("[data-close-add]").forEach((b) => b.addEventListener("click", closeAdd));

  // ---------- Editar ----------
  const editEditor = createEditor($("#editor-edit"), "edit"); editors.push(editEditor);
  const editSearch = $("#edit-search-panel");
  const editEditorPanel = $("#edit-editor-panel");
  const searchInput = $("#edit-search");
  const searchResults = $("#edit-results");
  const searchStatus = $("#edit-search-status");
  let searchTimer = null;
  let searchSeq = 0;

  function renderResults(songs, query) {
    searchResults.textContent = "";
    if (!songs.length) {
      searchStatus.textContent = query ? "Nenhum louvor encontrado para \"" + query + "\"." : "Digite um número ou parte do título.";
      return;
    }
    searchStatus.textContent = songs.length + (songs.length === 1 ? " resultado" : " resultados") + (query ? "" : " (primeiros louvores)");
    songs.forEach((song) => {
      const button = el("button", { type: "button", class: "result" }, [
        el("span", { class: "result-num", text: pad(song.number) }),
        el("span", { class: "result-title", text: song.title }),
      ]);
      if (song.is_illustrated) button.append(el("span", { class: "result-badge", text: "(ilustrado)" }));
      button.append(el("span", { class: "result-count", text: song.slide_count + " estr." }));
      button.addEventListener("click", () => loadSong(song.number));
      searchResults.append(button);
    });
  }

  function clearSearchResults() {
    clearTimeout(searchTimer);
    searchSeq += 1;
    searchResults.textContent = "";
    searchStatus.textContent = "Digite o número ou título do louvor para buscar.";
  }

  async function runSearch() {
    const query = searchInput.value.trim();
    if (!query) { clearSearchResults(); return; }
    const seq = ++searchSeq;
    try {
      const data = await api("/admin/api/songs?q=" + encodeURIComponent(query));
      if (seq !== searchSeq) return;
      renderResults(data.songs || [], query);
    } catch (error) {
      if (seq !== searchSeq) return;
      searchStatus.textContent = error.message;
    }
  }

  searchInput.addEventListener("input", () => {
    clearTimeout(searchTimer);
    if (!searchInput.value.trim()) { clearSearchResults(); return; }
    searchTimer = setTimeout(runSearch, 180);
  });
  searchInput.addEventListener("search", () => { if (!searchInput.value.trim()) clearSearchResults(); });
  searchInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      const first = $(".result", searchResults);
      if (first) first.click();
    } else if (event.key === "ArrowDown") {
      const first = $(".result", searchResults);
      if (first) { event.preventDefault(); first.focus(); }
    }
  });
  searchResults.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const items = $$(".result", searchResults);
    const index = items.indexOf(document.activeElement);
    if (index < 0) return;
    event.preventDefault();
    const next = event.key === "ArrowDown" ? items[index + 1] : (items[index - 1] || searchInput);
    if (next) next.focus();
  });

  const editFootButtons = [$("[data-act=preview]", overlayEdit), $("#edit-delete"), $("#edit-switch"), $("[data-act=save]", overlayEdit)];

  function showSearchPanel() {
    editSearch.hidden = false;
    editEditorPanel.hidden = true;
    editFootButtons.forEach((b) => { b.hidden = true; });
    activeEditor = null;
    setTimeout(() => { searchInput.focus(); searchInput.select(); }, 0);
    if (searchInput.value.trim()) runSearch(); else clearSearchResults();
  }

  async function loadSong(number) {
    try {
      const data = await api("/admin/api/songs/" + number);
      const song = data.song;
      editEditor.reset({ originalNumber: song.number, number: String(song.number), title: song.title, stanzas: song.stanzas });
      $("#edit-heading").textContent = "Editar louvor " + song.number + (song.is_illustrated ? " (ilustrado)" : "");
      editSearch.hidden = true;
      editEditorPanel.hidden = false;
      editFootButtons.forEach((b) => { b.hidden = false; });
      activeEditor = editEditor;
      editEditor.title.focus();
    } catch (error) {
      searchStatus.textContent = error.message;
    }
  }

  function openEdit() {
    homeFlash.hidden = true;
    searchInput.value = "";
    openOverlay(overlayEdit);
    showSearchPanel();
  }

  async function closeEdit() {
    if (!editEditorPanel.hidden && editEditor.dirty) {
      const ok = await askConfirm({ title: "Descartar alterações?", message: "As alterações feitas neste louvor ainda não foram salvas. Se descartar, elas serão perdidas.", confirmLabel: "Descartar", cancelLabel: "Continuar editando", variant: "warning" });
      if (!ok) return;
    }
    closeOverlay(overlayEdit);
    activeEditor = null;
  }

  $("#btn-edit").addEventListener("click", openEdit);
  $$("[data-close-edit]").forEach((b) => b.addEventListener("click", closeEdit));
  $("#edit-switch").addEventListener("click", async () => {
    if (editEditor.dirty) {
      const ok = await askConfirm({ title: "Descartar alterações?", message: "As alterações feitas neste louvor ainda não foram salvas. Se trocar de louvor, elas serão perdidas.", confirmLabel: "Descartar e trocar", cancelLabel: "Continuar editando", variant: "warning" });
      if (!ok) return;
    }
    showSearchPanel();
  });
  $("#edit-delete").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    const number = editEditor.originalNumber;
    const title = editEditor.title.value.trim();
    const okDelete = await askConfirm({ title: "Excluir louvor?", message: "O louvor " + number + " · " + title + " será excluído definitivamente e some de todas as máquinas na próxima sincronização.", confirmLabel: "Excluir louvor", cancelLabel: "Cancelar", variant: "danger" });
    if (!okDelete) return;
    button.disabled = true;
    try {
      const result = await api("/admin/api/songs/" + number, { method: "DELETE" });
      editEditor.dirty = false;
      closeOverlay(overlayEdit);
      activeEditor = null;
      showFlash(homeFlash, "Louvor " + number + " · " + title + " excluído. Versão dos dados: " + result.version + ".", "ok");
      refreshSummary();
    } catch (error) {
      showFlash(editEditor.flash, error.message, "error");
    } finally {
      button.disabled = false;
    }
  });

  overlayAdd.addEventListener("mousedown", (event) => { if (event.target === overlayAdd && overlayPreview.hidden && (!stanzaScreen || !stanzaScreen.isOpen())) closeAdd(); });
  overlayEdit.addEventListener("mousedown", (event) => { if (event.target === overlayEdit && overlayPreview.hidden && (!stanzaScreen || !stanzaScreen.isOpen())) closeEdit(); });

  document.addEventListener("keydown", (event) => {
    if (stanzaScreen && stanzaScreen.isOpen()) {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); stanzaScreen.cancel(); }
      return;
    }
    if (!overlayPreview.hidden) {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closePreview(); }
      else if (event.key === "ArrowLeft") { event.preventDefault(); movePreview(-1); }
      else if (event.key === "ArrowRight") { event.preventDefault(); movePreview(1); }
      return;
    }
    if (event.key === "Escape") {
      if (!overlayAdd.hidden) closeAdd();
      else if (!overlayEdit.hidden) closeEdit();
    }
  }, true);
