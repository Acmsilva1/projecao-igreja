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

  function centerIconSvg() {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "M2 3h12M4 6.5h8M2.5 10h11M4.5 13.5h7");
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.6");
    path.setAttribute("stroke-linecap", "round");
    svg.append(path);
    return svg;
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

  function cursorLineNumber(textarea) {
    if (!textarea) return 1;
    const pos = typeof textarea.selectionStart === "number" ? textarea.selectionStart : textarea.value.length;
    const before = textarea.value.slice(0, pos);
    return before.split("\n").length;
  }

  function getLyricLineCount(lyrics) {
    const text = String(lyrics || "");
    if (!text) return 1;
    return Math.max(1, text.split("\n").length);
  }

  function wordsInLine(lyrics, lineNum) {
    const lines = String(lyrics || "").split("\n");
    const line = lines[Math.max(0, (Number(lineNum) || 1) - 1)] || "";
    return line.trim().split(/\s+/).map((w) => w.replace(/^[,.;:!?]+|[,.;:!?]+$/g, "")).filter(Boolean);
  }

  function defaultPositionForExtra(text, kind) {
    const upper = String(text || "").trim().toLocaleUpperCase("pt-BR");
    if (kind === "block") {
      if (/^FINAL\s*:$/i.test(upper)) return "start";
      return "before";
    }
    return "end";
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

  const mobileQuery = window.matchMedia ? window.matchMedia("(max-width: 640px)") : { matches: false };
  const isMobile = () => Boolean(mobileQuery.matches);
  const editors = [];
  let stanzaScreen = null;

  const POSITION_OPTIONS = [
    ["end", "Fim da linha"],
    ["start", "Início da linha"],
    ["mid", "Meio da linha"],
    ["before", "Linha antes"],
    ["after", "Linha depois"],
  ];

  const KIND_OPTIONS = [
    ["auto", "Automático / Laranja"],
    ["text", "Texto livre (laranja)"],
    ["repeat", "Repetição (2X, 5X…)"],
    ["voice", "Voz ((H), (M)…)"],
    ["block", "Bloco (CORO, BIS…)"],
  ];

  // ---------- componente reutilizável de Extras e indicações (desktop e celular) ----------
  function renderExtrasBox(container, model, opts) {
    const onChange = opts.onChange;
    const getCursorLine = opts.getCursorLine || (() => 1);
    container.textContent = "";

    const lineCount = getLyricLineCount(model.lyrics);
    const makeLineOptions = (selectedLine) => {
      const sel = el("select", { "aria-label": "Linha do extra" });
      for (let i = 1; i <= lineCount; i += 1) {
        const opt = el("option", { value: String(i), text: "Linha " + i });
        if (i === selectedLine) opt.selected = true;
        sel.append(opt);
      }
      return sel;
    };

    const twoColsCheck = el("input", { type: "checkbox" });
    twoColsCheck.checked = Boolean(model.twoColumns);
    twoColsCheck.addEventListener("change", () => {
      model.twoColumns = twoColsCheck.checked;
      model.dirty = true;
      onChange();
    });

    const head = el("div", { class: "stanza-extras-head" }, [
      el("span", { class: "stanza-extras-title", text: "Extras e indicações" }),
      el("label", { class: "two-cols-toggle" }, [twoColsCheck, document.createTextNode("Exibir em duas colunas")]),
    ]);
    container.append(head);

    const list = el("div", { class: "extras-list" });
    if (!model.extras.length) {
      list.append(el("p", { class: "extras-empty", text: "Nenhum extra nesta estrofe. Use os botões acima ou adicione abaixo (texto livre entra em laranja)." }));
    } else {
      model.extras.forEach((ex, idx) => {
        const row = el("div", { class: "extra-row extra-kind-" + (ex.kind || "text") });
        const textInput = el("input", {
          type: "text",
          class: "extra-text-input",
          value: ex.text,
          "aria-label": "Texto do extra",
        });
        textInput.addEventListener("change", () => {
          const classified = classifyExtra(textInput.value);
          if (!classified.text) {
            model.extras.splice(idx, 1);
          } else {
            ex.text = classified.text;
            ex.kind = classified.kind;
          }
          model.dirty = true;
          renderExtrasBox(container, model, opts);
          onChange();
        });

        const clampedLine = Math.min(Math.max(1, Number(ex.line) || 1), lineCount);
        ex.line = clampedLine;
        const lineSel = makeLineOptions(clampedLine);
        lineSel.addEventListener("change", () => {
          ex.line = Number(lineSel.value) || 1;
          model.dirty = true;
          renderExtrasBox(container, model, opts);
          onChange();
        });

        const posSel = el("select", { "aria-label": "Posição do extra" });
        POSITION_OPTIONS.forEach(([val, label]) => {
          const opt = el("option", { value: val, text: label });
          if (val === ex.position) opt.selected = true;
          posSel.append(opt);
        });
        posSel.addEventListener("change", () => {
          ex.position = posSel.value;
          if (ex.position === "mid" && !ex.afterWord) {
            const words = wordsInLine(model.lyrics, ex.line);
            ex.afterWord = words[0] || "";
          }
          ex.sameLine = false;
          model.dirty = true;
          renderExtrasBox(container, model, opts);
          onChange();
        });

        row.append(textInput, lineSel, posSel);

        if (ex.position === "mid") {
          const words = wordsInLine(model.lyrics, ex.line);
          if (words.length) {
            const wordSel = el("select", { "aria-label": "Inserir após a palavra" });
            words.forEach((w) => {
              const opt = el("option", { value: w, text: "após “" + w + "”" });
              if (w.toLocaleLowerCase("pt-BR") === String(ex.afterWord || "").toLocaleLowerCase("pt-BR")) opt.selected = true;
              wordSel.append(opt);
            });
            wordSel.addEventListener("change", () => {
              ex.afterWord = wordSel.value;
              model.dirty = true;
              onChange();
            });
            row.append(wordSel);
          } else {
            const wordInput = el("input", {
              type: "text",
              class: "extra-word-input",
              value: ex.afterWord || "",
              placeholder: "Após palavra…",
              "aria-label": "Inserir após a palavra",
            });
            wordInput.addEventListener("change", () => {
              ex.afterWord = wordInput.value.trim();
              model.dirty = true;
              onChange();
            });
            row.append(wordInput);
          }
        }

        const rmBtn = el("button", {
          type: "button",
          class: "icon-btn extra-remove-btn",
          title: "Remover extra",
          "aria-label": "Remover extra",
          text: "×",
          onclick: () => {
            model.extras.splice(idx, 1);
            model.dirty = true;
            renderExtrasBox(container, model, opts);
            onChange();
          },
        });
        row.append(rmBtn);
        list.append(row);
      });
    }
    container.append(list);

    // Linha de adição rápida
    const newTextInput = el("input", {
      type: "text",
      "data-extra-new-text": "",
      placeholder: "Ex.: 2X, 5X, (H), CORO ou texto livre (laranja)",
      "aria-label": "Novo extra ou indicação",
    });
    const newKindSel = el("select", { "aria-label": "Tipo do extra" });
    KIND_OPTIONS.forEach(([val, label]) => newKindSel.append(el("option", { value: val, text: label })));

    const defaultLine = Math.min(Math.max(1, getCursorLine()), lineCount);
    const newLineSel = makeLineOptions(defaultLine);

    const newPosSel = el("select", { "aria-label": "Posição do novo extra" });
    POSITION_OPTIONS.forEach(([val, label]) => newPosSel.append(el("option", { value: val, text: label })));
    newPosSel.value = "end";

    newKindSel.addEventListener("change", () => {
      if (newKindSel.value === "block") newPosSel.value = "before";
      else newPosSel.value = "end";
    });

    const addExtra = () => {
      const raw = newTextInput.value.trim();
      if (!raw) { newTextInput.focus(); return; }
      const forced = newKindSel.value === "auto" ? undefined : newKindSel.value;
      const classified = classifyExtra(raw, forced);
      if (!classified.text) { newTextInput.focus(); return; }
      const lineNum = Math.min(Math.max(1, Number(newLineSel.value) || 1), lineCount);
      const pos = newPosSel.value || defaultPositionForExtra(classified.text, classified.kind);
      const words = pos === "mid" ? wordsInLine(model.lyrics, lineNum) : [];
      model.extras.push({
        id: createExtraId(),
        text: classified.text,
        kind: classified.kind,
        line: lineNum,
        position: pos,
        afterWord: words[0] || "",
        trailingPunct: "",
        sameLine: false,
      });
      model.dirty = true;
      renderExtrasBox(container, model, opts);
      onChange();
      const nextInput = $("[data-extra-new-text]", container);
      if (nextInput) nextInput.focus();
    };

    newTextInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        addExtra();
      }
    });

    const addBtn = el("button", {
      type: "button",
      class: "secondary",
      text: "+ Adicionar",
      onclick: addExtra,
    });

    const addRow = el("div", { class: "extra-add-row" }, [newTextInput, newKindSel, newLineSel, newPosSel, addBtn]);
    container.append(addRow);
  }

  // ---------- editor de estrofes (reutilizado em Adicionar e Editar) ----------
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
      active: null,
      savedSelection: null,
      centerAllUndo: null,
      dirty: false,
    };

    function markDirty() { editor.dirty = true; }

    function clearCenterAllUndo() {
      editor.centerAllUndo = null;
      if (editor.undoCenterAllBtn) editor.undoCenterAllBtn.hidden = true;
    }

    function autoGrow(textarea) {
      if (isMobile()) return;
      textarea.style.height = "auto";
      textarea.style.height = Math.max(96, textarea.scrollHeight + 2) + "px";
    }

    function syncReadonly(card) {
      const box = $(".stanza-readonly", card);
      if (!box) return;
      const model = card._model;
      const fullText = model ? serializeStanzaModel(model) : "";
      const empty = !fullText.trim();
      box.textContent = empty ? "Estrofe vazia — toque em Editar" : fullText;
      box.classList.toggle("is-empty", empty);
      box.classList.toggle("is-centered", Boolean(model && model.centered));
    }

    function syncCardVisuals(card) {
      const textarea = $(".stanza-text", card);
      const model = card._model;
      if (textarea.value !== model.lyrics) textarea.value = model.lyrics;
      textarea.classList.toggle("is-centered", Boolean(model.centered));
      const centerBtn = $("[data-act=center]", card);
      if (centerBtn) centerBtn.classList.toggle("is-active", Boolean(model.centered));
      const undoBtn = $("[data-act=undo-center]", card);
      if (undoBtn) undoBtn.hidden = !card._centerUndo;
      autoGrow(textarea);
      syncReadonly(card);
    }

    function refreshCardExtras(card) {
      const extrasBox = $(".stanza-extras", card);
      const textarea = $(".stanza-text", card);
      if (!extrasBox) return;
      renderExtrasBox(extrasBox, card._model, {
        getCursorLine: () => cursorLineNumber(textarea),
        onChange: () => {
          card._centerUndo = null;
          clearCenterAllUndo();
          markDirty();
          syncCardVisuals(card);
        },
      });
    }

    function setActive(textarea) {
      $$(".stanza.is-active", editor.list).forEach((c) => c.classList.remove("is-active"));
      editor.active = textarea;
      if (textarea) {
        const card = textarea.closest(".stanza");
        if (card) card.classList.add("is-active");
      }
    }

    function focusIfDesktop(textarea) {
      if (!textarea || isMobile()) return;
      textarea.focus();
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
      const textarea = el("textarea", {
        class: "stanza-text",
        spellcheck: "false",
        placeholder: "Digite apenas a letra da estrofe (extras e parênteses vão abaixo)",
      });
      textarea.value = model.lyrics;

      const readonly = el("div", {
        class: "stanza-readonly",
        role: "button",
        tabindex: "0",
        "aria-label": "Abrir edição da estrofe",
      });
      const extrasBox = el("div", { class: "stanza-extras" });

      const centerBtn = el("button", {
        type: "button",
        class: "icon-btn center-btn",
        "data-act": "center",
        title: "Centralizar estrofe (remove espaços avulsos e desativa duas colunas)",
      }, [centerIconSvg(), document.createTextNode("Centralizar")]);

      const undoBtn = el("button", {
        type: "button",
        class: "icon-btn undo-btn",
        "data-act": "undo-center",
        title: "Desfazer centralização",
        text: "Desfazer",
      });
      undoBtn.hidden = true;

      const card = el("div", { class: "stanza" }, [
        el("div", { class: "stanza-head" }, [
          el("span", { class: "stanza-label" }),
          el("div", { class: "stanza-tools" }, [
            el("button", { type: "button", class: "icon-btn stanza-edit-btn", "data-act": "edit-stanza", text: "✎ Editar" }),
            centerBtn,
            undoBtn,
            el("button", { type: "button", class: "icon-btn", "data-act": "up", title: "Mover para cima", text: "↑" }),
            el("button", { type: "button", class: "icon-btn", "data-act": "down", title: "Mover para baixo", text: "↓" }),
            el("button", { type: "button", class: "icon-btn", "data-act": "dup", title: "Duplicar estrofe", text: "Duplicar" }),
            el("button", { type: "button", class: "icon-btn", "data-act": "remove", title: "Remover estrofe", text: "Remover" }),
          ]),
        ]),
        readonly,
        textarea,
        extrasBox,
      ]);
      card._model = model;
      card._centerUndo = null;
      card._refreshExtras = () => refreshCardExtras(card);
      card._syncVisuals = () => syncCardVisuals(card);

      if (insertAfterCard && insertAfterCard.parentNode === editor.list) insertAfterCard.after(card);
      else editor.list.append(card);

      const openOnMobile = () => {
        if (stanzaScreen) stanzaScreen.open(editor, textarea, { isNew: false });
      };
      readonly.addEventListener("click", openOnMobile);
      readonly.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openOnMobile(); }
      });

      const saveCaret = () => {
        editor.savedSelection = { start: textarea.selectionStart, end: textarea.selectionEnd };
      };
      textarea.addEventListener("focus", () => { setActive(textarea); saveCaret(); });
      textarea.addEventListener("click", saveCaret);
      textarea.addEventListener("keyup", saveCaret);
      textarea.addEventListener("select", saveCaret);
      textarea.addEventListener("input", () => {
        const prevLyrics = card._model.lyrics;
        const nextLyrics = textarea.value;
        const oldCount = getLyricLineCount(prevLyrics);
        const newCount = getLyricLineCount(nextLyrics);
        card._model.extras = remapExtrasForLyricsEdit(card._model.extras, prevLyrics, nextLyrics);
        card._model.lyrics = nextLyrics;
        card._model.dirty = true;
        card._centerUndo = null;
        clearCenterAllUndo();
        saveCaret();
        autoGrow(textarea);
        syncReadonly(card);
        if (oldCount !== newCount) refreshCardExtras(card);
        markDirty();
      });

      card.addEventListener("click", async (event) => {
        const btn = event.target.closest("button[data-act]");
        if (!btn) return;
        const act = btn.dataset.act;
        if (act === "edit-stanza") { openOnMobile(); return; }
        if (act === "center") {
          card._centerUndo = cloneModel(card._model);
          card._model = centerStanzaModel(card._model);
          markDirty();
          refreshCardExtras(card);
          syncCardVisuals(card);
          return;
        }
        if (act === "undo-center") {
          if (!card._centerUndo) return;
          card._model = card._centerUndo;
          card._centerUndo = null;
          refreshCardExtras(card);
          syncCardVisuals(card);
          return;
        }
        if (act === "up" && card.previousElementSibling) card.previousElementSibling.before(card);
        else if (act === "down" && card.nextElementSibling) card.nextElementSibling.after(card);
        else if (act === "dup") {
          const serialized = serializeStanzaModel(card._model);
          const copy = addStanza(serialized, card);
          copy.closest(".stanza")._model.dirty = true;
          markDirty();
          renumber();
          focusIfDesktop(copy);
          return;
        } else if (act === "remove") {
          if ($$(".stanza", editor.list).length <= 1) return;
          if (serializeStanzaModel(card._model).trim()) {
            const label = $(".stanza-label", card).textContent || "esta estrofe";
            const ok = await askConfirm({ title: "Remover estrofe?", message: "A " + label.toLowerCase() + " será removida deste louvor.", confirmLabel: "Remover estrofe", cancelLabel: "Manter estrofe", variant: "danger" });
            if (!ok) return;
            if (!card.isConnected) return;
          }
          const neighbour = card.nextElementSibling || card.previousElementSibling;
          if (editor.active === textarea) { editor.active = null; editor.savedSelection = null; }
          card.remove();
          markDirty();
          renumber();
          if (neighbour) focusIfDesktop($(".stanza-text", neighbour));
          return;
        }
        markDirty();
        renumber();
        focusIfDesktop(textarea);
      });

      refreshCardExtras(card);
      syncCardVisuals(card);
      return textarea;
    }

    editor.setStanzas = function (stanzas) {
      editor.list.textContent = "";
      editor.active = null;
      editor.savedSelection = null;
      clearCenterAllUndo();
      const items = stanzas && stanzas.length ? stanzas : [""];
      items.forEach((text) => addStanza(text));
      renumber();
      $$(".stanza", editor.list).forEach(syncCardVisuals);
    };

    editor.getStanzas = function () {
      return $$(".stanza", editor.list)
        .map((card) => serializeStanzaModel(card._model))
        .filter((text) => text.trim().length > 0);
    };

    editor.addEmptyStanza = function () {
      const textarea = addStanza("");
      renumber();
      markDirty();
      if (isMobile() && stanzaScreen) {
        stanzaScreen.open(editor, textarea, { isNew: true });
        return;
      }
      textarea.focus();
      textarea.scrollIntoView({ block: "nearest", behavior: "smooth" });
    };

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
          card._centerUndo = null;
          card._model = centerStanzaModel(card._model);
          card._refreshExtras();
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
            card._refreshExtras();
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

    // Chips de itens especiais: adicionam diretamente no bloco Extras e indicações da estrofe ativa.
    $$("[data-chips] .chip", root).forEach((chip) => {
      const snapshot = () => {
        const focused = document.activeElement;
        if (focused && focused.classList && focused.classList.contains("stanza-text") && editor.list.contains(focused)) {
          editor.active = focused;
          editor.savedSelection = { start: focused.selectionStart, end: focused.selectionEnd };
        }
      };
      chip.addEventListener("pointerdown", snapshot);
      chip.addEventListener("touchstart", snapshot, { passive: true });
      chip.addEventListener("mousedown", (event) => { snapshot(); event.preventDefault(); });
      chip.addEventListener("click", () => addChipToActiveStanza(editor, chip.dataset.marker, chip.dataset.kind));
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

  function addChipToActiveStanza(editor, marker, kind) {
    let textarea = editor.active;
    const areas = $$(".stanza-text", editor.list);
    if (!textarea || !areas.includes(textarea)) {
      textarea = areas[0];
    }
    if (!textarea) return;
    const card = textarea.closest(".stanza");
    if (!card || !card._model) return;

    const lineCount = getLyricLineCount(card._model.lyrics);
    let lineNum = cursorLineNumber(textarea);
    if (document.activeElement !== textarea && editor.savedSelection) {
      lineNum = textarea.value.slice(0, editor.savedSelection.start).split("\n").length;
    }
    lineNum = Math.min(Math.max(1, lineNum), lineCount);

    const classified = classifyExtra(marker, kind);
    const position = defaultPositionForExtra(classified.text, classified.kind);
    card._model.extras.push({
      id: createExtraId(),
      text: classified.text,
      kind: classified.kind,
      line: lineNum,
      position,
      afterWord: "",
      trailingPunct: "",
      sameLine: false,
    });
    card._model.dirty = true;
    editor.dirty = true;
    card._refreshExtras();
    card._syncVisuals();
  }

  // ---------- tela dedicada de uma estrofe (celular <= 640px) ----------
  (function setupStanzaScreen() {
    const overlay = $("#overlay-stanza");
    if (!overlay) return;
    const titleEl = $("#stanza-edit-title");
    const text = $("#stanza-edit-text");
    const extrasMount = $("#stanza-edit-extras");
    const centerBtn = $("#stanza-edit-center");
    const undoBtn = $("#stanza-edit-undo");
    let session = null;
    let saved = null;

    function remember() { saved = { start: text.selectionStart, end: text.selectionEnd }; }
    ["focus", "click", "keyup", "keydown", "select", "mouseup", "input", "touchend", "pointerup"].forEach((evt) => text.addEventListener(evt, remember));
    text.addEventListener("blur", () => {
      const reset = text.selectionStart === 0 && text.selectionEnd === 0;
      const hadCaret = saved && (saved.start !== 0 || saved.end !== 0);
      if (reset && hadCaret) return;
      remember();
    });

    function syncMobileVisuals() {
      if (!session) return;
      if (text.value !== session.draft.lyrics) text.value = session.draft.lyrics;
      text.classList.toggle("is-centered", Boolean(session.draft.centered));
      if (centerBtn) centerBtn.classList.toggle("is-active", Boolean(session.draft.centered));
      if (undoBtn) undoBtn.hidden = !session.centerUndo;
    }

    function renderMobileExtras() {
      if (!session || !extrasMount) return;
      renderExtrasBox(extrasMount, session.draft, {
        getCursorLine: () => {
          const pos = saved ? saved.start : text.value.length;
          return text.value.slice(0, pos).split("\n").length;
        },
        onChange: () => {
          session.centerUndo = null;
          syncMobileVisuals();
        },
      });
    }

    text.addEventListener("input", () => {
      if (!session) return;
      const prevLyrics = session.draft.lyrics;
      const nextLyrics = text.value;
      const oldCount = getLyricLineCount(prevLyrics);
      const newCount = getLyricLineCount(nextLyrics);
      session.draft.extras = remapExtrasForLyricsEdit(session.draft.extras, prevLyrics, nextLyrics);
      session.draft.lyrics = nextLyrics;
      session.draft.dirty = true;
      session.centerUndo = null;
      if (oldCount !== newCount) renderMobileExtras();
      syncMobileVisuals();
    });

    if (centerBtn) {
      centerBtn.addEventListener("click", () => {
        if (!session) return;
        session.centerUndo = cloneModel(session.draft);
        session.draft = centerStanzaModel(session.draft);
        renderMobileExtras();
        syncMobileVisuals();
      });
    }
    if (undoBtn) {
      undoBtn.addEventListener("click", () => {
        if (!session || !session.centerUndo) return;
        session.draft = session.centerUndo;
        session.centerUndo = null;
        renderMobileExtras();
        syncMobileVisuals();
      });
    }

    function addMobileChip(marker, kind) {
      if (!session) return;
      const lineCount = getLyricLineCount(session.draft.lyrics);
      const pos = document.activeElement === text ? text.selectionStart : (saved ? saved.start : text.value.length);
      const lineNum = Math.min(Math.max(1, text.value.slice(0, pos).split("\n").length), lineCount);
      const classified = classifyExtra(marker, kind);
      session.draft.extras.push({
        id: createExtraId(),
        text: classified.text,
        kind: classified.kind,
        line: lineNum,
        position: defaultPositionForExtra(classified.text, classified.kind),
        afterWord: "",
        trailingPunct: "",
        sameLine: false,
      });
      session.draft.dirty = true;
      renderMobileExtras();
    }

    $$("[data-chips] .chip", overlay).forEach((chip) => {
      const snapshot = () => { if (document.activeElement === text) remember(); };
      chip.addEventListener("pointerdown", snapshot);
      chip.addEventListener("touchstart", snapshot, { passive: true });
      chip.addEventListener("mousedown", (event) => { snapshot(); event.preventDefault(); });
      chip.addEventListener("click", () => addMobileChip(chip.dataset.marker, chip.dataset.kind));
    });

    function open(editor, textarea, options) {
      const card = textarea.closest(".stanza");
      const index = $$(".stanza", editor.list).indexOf(card);
      const scroller = editor.root.closest(".modal-body") || editor.root;
      const draft = cloneModel(card._model);
      session = {
        editor,
        textarea,
        card,
        scroller,
        scrollTop: scroller.scrollTop,
        originalSerialized: serializeStanzaModel(card._model),
        draft,
        centerUndo: null,
        isNew: Boolean(options && options.isNew),
      };
      titleEl.textContent = "Editando Estrofe " + (index + 1);
      text.value = draft.lyrics;
      saved = { start: text.value.length, end: text.value.length };
      renderMobileExtras();
      syncMobileVisuals();
      openOverlay(overlay);
      text.focus();
      text.setSelectionRange(saved.start, saved.end);
      text.scrollTop = 0;
    }

    function close(commit) {
      if (!session) return;
      const current = session;
      session = null;
      const { editor, card, scroller, scrollTop, isNew, draft } = current;
      if (commit) {
        if (draft.dirty) {
          card._model = draft;
          editor.dirty = true;
        }
        card._refreshExtras();
        card._syncVisuals();
      } else if (isNew && !current.originalSerialized.trim() && !serializeStanzaModel(card._model).trim() && $$(".stanza", editor.list).length > 1) {
        card.remove();
        editor.dirty = true;
      }
      if (card.isConnected) editor.syncReadonlyCard(card);
      renumberSafe(editor);
      closeOverlay(overlay);
      text.blur();
      scroller.scrollTop = scrollTop;
      requestAnimationFrame(() => { scroller.scrollTop = scrollTop; });
    }

    function renumberSafe(editor) {
      const cards = $$(".stanza", editor.list);
      cards.forEach((card, index) => {
        $(".stanza-label", card).textContent = "Estrofe " + (index + 1);
        $("[data-act=up]", card).disabled = index === 0;
        $("[data-act=down]", card).disabled = index === cards.length - 1;
        $("[data-act=remove]", card).disabled = cards.length === 1;
      });
    }

    $("#stanza-edit-done").addEventListener("click", () => close(true));
    $("#stanza-edit-cancel").addEventListener("click", () => close(false));
    $("#stanza-edit-close").addEventListener("click", () => close(false));

    stanzaScreen = {
      open,
      isOpen: () => !overlay.hidden,
      cancel: () => close(false),
      commit: () => close(true),
    };

    const onChange = () => {
      if (!isMobile() && !overlay.hidden) close(true);
      editors.forEach((editor) => editor.syncReadonlyAll && editor.syncReadonlyAll());
    };
    if (mobileQuery.addEventListener) mobileQuery.addEventListener("change", onChange);
    else if (mobileQuery.addListener) mobileQuery.addListener(onChange);
  })();

  // ---------- prévia fiel ao SongTextContent do Electron ----------
  function renderSongLine(line) {
    const normalized = line.trim().toLocaleUpperCase("pt-BR");
    const isInstrumental = isInstrumentalLine(line);
    const isMarker = isChorusLabel(normalized) || isInstrumental || normalized === "BIS" || isRepeatMarker(normalized);
    const lineSpan = el("span", { class: isMarker ? "projected-song-marker" : "song-text-line" });
    if (isInstrumental) lineSpan.append(el("span", { class: "projected-instrument-note", "aria-hidden": "true", text: "♪" }));
    const segments = splitSongLineSegments(line);
    segments.forEach((segment) => {
      if (!segment) return;
      const isVoiceMarker = isVoiceMarkerSegment(segment);
      const isInlineRepeat = !isMarker && isInlineRepeatSegment(segment);
      const isParenthetical = !isMarker && /^\([^()\r\n]+\)$/.test(segment) && !isInlineRepeat;
      const finalLabel = !isMarker ? /^(\s*)(FINAL)(?=$|[\s:/-])(.*)$/i.exec(segment) : null;
      if (isVoiceMarker) lineSpan.append(el("span", { class: "song-voice-marker", text: segment }));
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

  overlayAdd.addEventListener("mousedown", (event) => { if (event.target === overlayAdd && overlayPreview.hidden) closeAdd(); });
  overlayEdit.addEventListener("mousedown", (event) => { if (event.target === overlayEdit && overlayPreview.hidden) closeEdit(); });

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
