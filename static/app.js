(() => {
  "use strict";

  // Strong RTL characters: Arabic, Hebrew, Syriac, Thaana, Arabic Presentation Forms
  const RTL_CHAR_RE = /[\u0591-\u07FF\u200F\u202B\u202E\uFB1D-\uFDFD\uFE70-\uFEFC]/;
  const LTR_CHAR_RE = /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]/;

  const state = {
    filePath: null,
    fileDir: null,
    fileName: null,
    mtime: null,
    size: null,
    rawMarkdown: "",
    dirMode: localStorage.getItem("mdv_dir") || "auto",
    theme: localStorage.getItem("mdv_theme") || "light",
    fontSize: parseInt(localStorage.getItem("mdv_font") || "16", 10),
    sidebarHidden: localStorage.getItem("mdv_sidebar") === "hidden",
    pollTimer: null,
    tocHeadings: [],
    tocLinks: [],
    findMatches: [],
    findIndex: -1,
  };

  const els = {
    layout: document.getElementById("layout"),
    content: document.getElementById("content"),
    welcome: document.getElementById("welcome-view"),
    mainScroll: document.getElementById("main-scroll"),
    fileName: document.getElementById("file-name"),
    filePath: document.getElementById("file-path"),
    paneToc: document.getElementById("pane-toc"),
    siblingsSection: document.getElementById("siblings-section"),
    siblingsList: document.getElementById("siblings-list"),
    recentList: document.getElementById("recent-list"),
    welcomeRecent: document.getElementById("welcome-recent"),
    welcomeRecentList: document.getElementById("welcome-recent-list"),
    themeLabel: document.getElementById("theme-label"),
    dropOverlay: document.getElementById("drop-overlay"),
    toast: document.getElementById("toast"),
    fallbackInput: document.getElementById("fallback-file-input"),
    btnEdit: document.getElementById("btn-edit"),
    btnUpdate: document.getElementById("btn-update"),
    btnCheckUpdate: document.getElementById("btn-check-update"),
    updateModal: document.getElementById("update-modal"),
    updateVerLine: document.getElementById("update-ver-line"),
    updateStatus: document.getElementById("update-status"),
    updateNotes: document.getElementById("update-notes"),
    btnModalCheck: document.getElementById("btn-modal-check"),
    btnModalReleases: document.getElementById("btn-modal-releases"),
    btnModalInstall: document.getElementById("btn-modal-install"),
    btnModalRestart: document.getElementById("btn-modal-restart"),
    findBar: document.getElementById("find-bar"),
    findInput: document.getElementById("find-input"),
    findCount: document.getElementById("find-count"),
  };

  // Configure marked for GFM
  if (window.marked) {
    marked.setOptions({
      gfm: true,
      breaks: false,
    });
  }

  /* ======================== XSS Sanitization ======================== */

  const BLOCKED_TAGS = "script, iframe, object, embed, base, meta, link[rel='import']";

  function sanitizeDOM(container) {
    container.querySelectorAll(BLOCKED_TAGS).forEach((el) => el.remove());
    container.querySelectorAll("*").forEach((el) => {
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        const val = (attr.value || "").trim().toLowerCase();
        if (name.startsWith("on")) {
          el.removeAttribute(attr.name);
        } else if (
          (name === "href" || name === "src" || name === "xlink:href") &&
          /^(javascript|vbscript):/i.test(val)
        ) {
          el.removeAttribute(attr.name);
        }
      }
    });
  }

  /* ==================== Offline Syntax Highlighting ==================== */

  function escapeHTML(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  const LANG_RULES = {
    python: /(#[^\n]*|"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\b(?:and|as|assert|async|await|break|class|continue|def|del|elif|else|except|False|finally|for|from|global|if|import|in|is|lambda|None|nonlocal|not|or|pass|raise|return|True|try|while|with|yield)\b|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*(?=\s*\())/g,
    javascript: /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|`(?:\\.|[^`\\])*`|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\b(?:async|await|break|case|catch|class|const|continue|default|delete|do|else|export|extends|false|finally|for|from|function|if|import|in|instanceof|let|new|null|of|return|static|super|switch|this|throw|true|try|typeof|undefined|var|void|while|yield)\b|\b\d+(?:\.\d+)?\b|\b[A-Za-z_$][\w$]*(?=\s*\())/g,
    bash: /(#[^\n]*|"(?:\\.|[^"\\])*"|'[^']*'|\b(?:if|then|else|elif|fi|for|do|done|while|case|esac|in|function|local|export|return|exit|set|cd|echo|sudo|grep|awk|sed|curl|git|python3?|pip3?|npm|docker|systemctl|chmod|chown|mkdir|rm|cp|mv|ls|cat|find)\b|\$\{?[A-Za-z_]\w*\}?|\b\d+\b)/g,
    json: /("(?:\\.|[^"\\\n])*"\s*:|"(?:\\.|[^"\\\n])*"|\b(?:true|false|null)\b|-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)/g,
    sql: /(--[^\n]*|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|\b(?:SELECT|FROM|WHERE|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CREATE|TABLE|ALTER|DROP|INDEX|JOIN|LEFT|RIGHT|INNER|OUTER|ON|GROUP|BY|ORDER|ASC|DESC|LIMIT|OFFSET|HAVING|AS|AND|OR|NOT|IN|IS|NULL|DISTINCT|UNION|ALL|CASE|WHEN|THEN|ELSE|END|COUNT|SUM|AVG|MIN|MAX)\b|\b\d+(?:\.\d+)?\b)/gi,
    xml: /(<!--[\s\S]*?-->|<\/?[A-Za-z][\w:-]*|\s[A-Za-z_:][\w:.-]*(?==)|"(?:[^"]*)"|'(?:[^']*)'|\/?>)/g,
    yaml: /(#[^\n]*|^[ \t]*[A-Za-z0-9_.-]+(?=\s*:)|"(?:\\.|[^"\\\n])*"|'(?:''|[^'])*'|\b(?:true|false|null|yes|no)\b|\b\d+(?:\.\d+)?\b)/gm,
    css: /(\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|#[0-9a-fA-F]{3,8}\b|\b\d+(?:\.\d+)?(?:px|em|rem|%|vh|vw|s|ms)?\b|[a-z-]+(?=\s*:))/g,
  };

  const LANG_ALIASES = {
    py: "python",
    python: "python",
    python3: "python",
    js: "javascript",
    jsx: "javascript",
    ts: "javascript",
    tsx: "javascript",
    javascript: "javascript",
    typescript: "javascript",
    sh: "bash",
    bash: "bash",
    shell: "bash",
    zsh: "bash",
    json: "json",
    sql: "sql",
    psql: "sql",
    postgresql: "sql",
    xml: "xml",
    html: "xml",
    svg: "xml",
    qweb: "xml",
    yml: "yaml",
    yaml: "yaml",
    css: "css",
    scss: "css",
  };

  function classifyToken(token, lang) {
    if (lang === "xml") {
      if (token.startsWith("<!--")) return "hl-com";
      if (token.startsWith("<") || token === ">" || token === "/>") return "hl-tag";
      if (token.startsWith('"') || token.startsWith("'")) return "hl-str";
      return "hl-attr";
    }
    if (lang === "json") {
      if (token.startsWith('"') && token.endsWith(":")) return "hl-attr";
      if (token.startsWith('"')) return "hl-str";
      if (/^(true|false|null)$/.test(token)) return "hl-kw";
      return "hl-num";
    }
    if (lang === "css") {
      if (token.startsWith("/*")) return "hl-com";
      if (token.startsWith('"') || token.startsWith("'")) return "hl-str";
      if (token.startsWith("#") || /^\d/.test(token)) return "hl-num";
      return "hl-attr";
    }
    if (
      token.startsWith("#") ||
      token.startsWith("//") ||
      token.startsWith("/*") ||
      token.startsWith("--")
    ) {
      return "hl-com";
    }
    if (
      token.startsWith('"') ||
      token.startsWith("'") ||
      token.startsWith("`")
    ) {
      return "hl-str";
    }
    if (/^-?\d/.test(token)) return "hl-num";
    if (token.startsWith("$")) return "hl-attr";
    if (lang === "yaml" && !/^(true|false|null|yes|no)$/i.test(token)) {
      return "hl-attr";
    }
    if (/^[A-Za-z_$]/.test(token)) {
      // Distinguish function calls vs keywords
      if (
        (lang === "python" || lang === "javascript") &&
        !/^(and|as|assert|async|await|break|case|catch|class|const|continue|def|default|del|delete|do|elif|else|except|export|extends|False|false|finally|for|from|function|global|if|import|in|instanceof|is|lambda|let|new|None|nonlocal|not|null|of|or|pass|raise|return|static|super|switch|this|throw|True|true|try|typeof|undefined|var|void|while|with|yield)$/.test(token)
      ) {
        return "hl-fn";
      }
      return "hl-kw";
    }
    return "";
  }

  function highlightCode(text, rawLang) {
    const lang = LANG_ALIASES[(rawLang || "").toLowerCase()];
    const regex = lang ? LANG_RULES[lang] : null;
    if (!regex) return escapeHTML(text);

    regex.lastIndex = 0;
    let out = "";
    let last = 0;
    let m;
    while ((m = regex.exec(text)) !== null) {
      if (m.index > last) {
        out += escapeHTML(text.slice(last, m.index));
      }
      const tok = m[0];
      const cls = classifyToken(tok, lang);
      if (lang === "json" && cls === "hl-attr" && tok.endsWith(":")) {
        out += `<span class="hl-attr">${escapeHTML(tok.slice(0, -1))}</span>:`;
      } else if (cls) {
        out += `<span class="${cls}">${escapeHTML(tok)}</span>`;
      } else {
        out += escapeHTML(tok);
      }
      last = regex.lastIndex;
      if (m[0].length === 0) regex.lastIndex++;
    }
    if (last < text.length) {
      out += escapeHTML(text.slice(last));
    }
    return out;
  }

  /* ==================== BiDi Direction Detection ==================== */

  function detectDirection(text) {
    if (!text) return "ltr";
    for (const ch of text) {
      if (RTL_CHAR_RE.test(ch)) return "rtl";
      if (LTR_CHAR_RE.test(ch)) return "ltr";
    }
    return "ltr";
  }

  function detectElementDirection(el) {
    const clone = el.cloneNode(true);
    clone.querySelectorAll("pre, code").forEach((c) => c.remove());
    const cleaned = (clone.textContent || "").trim();
    if (cleaned) {
      return detectDirection(cleaned);
    }
    return detectDirection((el.textContent || "").trim());
  }

  function applyDirection(container, mode) {
    if (mode === "rtl") {
      container.setAttribute("dir", "rtl");
    } else if (mode === "ltr") {
      container.setAttribute("dir", "ltr");
    } else {
      const docDir = detectElementDirection(container);
      container.setAttribute("dir", docDir);
    }

    const blockSelectors = "p, h1, h2, h3, h4, h5, h6, li, td, th, dt, dd, figcaption";
    container.querySelectorAll(blockSelectors).forEach((el) => {
      el.setAttribute("dir", mode === "auto" ? detectElementDirection(el) : mode);
    });

    const containerSelectors = "ul, ol, blockquote, table";
    container.querySelectorAll(containerSelectors).forEach((el) => {
      el.setAttribute("dir", mode === "auto" ? detectElementDirection(el) : mode);
    });

    container.querySelectorAll("pre, .code-block").forEach((el) => {
      el.setAttribute("dir", "ltr");
    });
  }

  /* ==================== Content Post-Processing ==================== */

  function postProcessContent(container) {
    // 1. Wrap tables for horizontal scrolling
    container.querySelectorAll("table").forEach((table) => {
      if (!table.parentElement.classList.contains("table-wrap")) {
        const wrap = document.createElement("div");
        wrap.className = "table-wrap";
        table.parentNode.insertBefore(wrap, table);
        wrap.appendChild(table);
      }
    });

    // 2. Enhance fenced code blocks with syntax highlighting, language badge & copy button
    container.querySelectorAll("pre").forEach((pre) => {
      if (pre.parentElement.classList.contains("code-block")) return;
      const code = pre.querySelector("code");
      let lang = "";
      const rawText = code ? code.textContent : pre.textContent;
      if (code) {
        const match = (code.className || "").match(/language-([\w-]+)/);
        if (match) lang = match[1];
        if (lang) {
          code.innerHTML = highlightCode(rawText, lang);
        }
      }

      const wrapper = document.createElement("div");
      wrapper.className = "code-block";
      wrapper.setAttribute("dir", "ltr");

      const header = document.createElement("div");
      header.className = "code-header";
      const label = document.createElement("span");
      label.textContent = lang || "code";

      const copyBtn = document.createElement("button");
      copyBtn.className = "copy-btn";
      copyBtn.textContent = "Copy";
      copyBtn.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(rawText);
          copyBtn.textContent = "Copied!";
          setTimeout(() => (copyBtn.textContent = "Copy"), 1400);
        } catch {
          showToast("Copy failed");
        }
      });

      header.appendChild(label);
      header.appendChild(copyBtn);
      pre.parentNode.insertBefore(wrapper, pre);
      wrapper.appendChild(header);
      wrapper.appendChild(pre);
    });

    // 3. Rewrite relative image paths to /api/asset
    if (state.fileDir) {
      container.querySelectorAll("img").forEach((img) => {
        const src = img.getAttribute("src") || "";
        if (src && !/^(https?:|data:|blob:|\/api\/)/i.test(src)) {
          img.src = `/api/asset?base=${encodeURIComponent(state.fileDir)}&rel=${encodeURIComponent(src)}`;
        }
      });
    }

    // 4. Intercept links: relative .md links open in viewer, external links open in browser
    container.querySelectorAll("a").forEach((a) => {
      const href = a.getAttribute("href") || "";
      if (!href || href.startsWith("#")) return;
      if (/^(https?:|mailto:)/i.test(href)) {
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        return;
      }
      if (state.fileDir && /\.(md|markdown|mkd|txt)(#.*)?$/i.test(href)) {
        a.addEventListener("click", (e) => {
          e.preventDefault();
          const cleanHref = href.split("#")[0];
          const targetPath = resolveRelativePath(state.fileDir, decodeURIComponent(cleanHref));
          openFilePath(targetPath);
        });
      }
    });

    // 5. Build Table of Contents
    buildTOC(container);
  }

  function resolveRelativePath(baseDir, rel) {
    if (rel.startsWith("/") || /^[A-Za-z]:[\\/]/.test(rel)) return rel;
    const isWin = /^[A-Za-z]:\\/.test(baseDir);
    const sep = isWin ? "\\" : "/";
    const normalizedBase = baseDir.replace(/[\\/]+$/, "");
    const parts = normalizedBase.split(/[\\/]/);
    for (const seg of rel.split(/[\\/]/)) {
      if (!seg || seg === ".") continue;
      if (seg === "..") {
        if (parts.length > 1) parts.pop();
      } else {
        parts.push(seg);
      }
    }
    return parts.join(sep) || sep;
  }

  /* ==================== TOC & Active Section Highlight ==================== */

  function buildTOC(container) {
    const headings = Array.from(container.querySelectorAll("h1, h2, h3, h4"));
    state.tocHeadings = headings;
    state.tocLinks = [];
    els.paneToc.innerHTML = "";
    if (!headings.length) {
      els.paneToc.innerHTML = '<div class="empty-hint">No headings in document</div>';
      return;
    }
    headings.forEach((h, idx) => {
      if (!h.id) h.id = `heading-${idx}`;
      const level = parseInt(h.tagName.substring(1), 10);
      const item = document.createElement("a");
      item.href = `#${h.id}`;
      item.className = `toc-item toc-level-${level}`;
      item.textContent = h.textContent.trim();
      item.setAttribute("dir", detectDirection(item.textContent));
      item.addEventListener("click", (e) => {
        e.preventDefault();
        h.scrollIntoView({ behavior: "smooth", block: "start" });
        setActiveTOC(idx);
      });
      els.paneToc.appendChild(item);
      state.tocLinks.push(item);
    });
    updateActiveTOCOnScroll();
  }

  function setActiveTOC(activeIdx) {
    state.tocLinks.forEach((link, idx) => {
      link.classList.toggle("active", idx === activeIdx);
    });
    const activeEl = state.tocLinks[activeIdx];
    if (activeEl && activeEl.scrollIntoView) {
      activeEl.scrollIntoView({ block: "nearest" });
    }
  }

  function updateActiveTOCOnScroll() {
    if (!state.tocHeadings.length) return;
    const scrollTop = els.mainScroll.scrollTop;
    let activeIdx = 0;
    for (let i = 0; i < state.tocHeadings.length; i++) {
      if (state.tocHeadings[i].offsetTop - 90 <= scrollTop) {
        activeIdx = i;
      } else {
        break;
      }
    }
    setActiveTOC(activeIdx);
  }

  let tocRaf = false;
  els.mainScroll.addEventListener("scroll", () => {
    if (tocRaf) return;
    tocRaf = true;
    requestAnimationFrame(() => {
      tocRaf = false;
      updateActiveTOCOnScroll();
    });
  });

  /* ==================== Find in Document (Ctrl+F) ==================== */

  function clearFindHighlights() {
    els.content.querySelectorAll("mark.mdv-find-hit").forEach((mark) => {
      const parent = mark.parentNode;
      if (!parent) return;
      parent.replaceChild(document.createTextNode(mark.textContent || ""), mark);
      parent.normalize();
    });
    state.findMatches = [];
    state.findIndex = -1;
    els.findCount.textContent = "0 / 0";
  }

  function runFind(query) {
    clearFindHighlights();
    const q = (query || "").trim();
    if (!q || els.content.hidden) return;

    const lowerQ = q.toLowerCase();
    const walker = document.createTreeWalker(els.content, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        const p = node.parentElement;
        if (!p || p.closest(".code-header")) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });

    const textNodes = [];
    let current;
    while ((current = walker.nextNode())) {
      if (current.nodeValue.toLowerCase().includes(lowerQ)) {
        textNodes.push(current);
      }
    }

    const matches = [];
    textNodes.forEach((node) => {
      const text = node.nodeValue;
      const lowerText = text.toLowerCase();
      const frag = document.createDocumentFragment();
      let pos = 0;
      let idx;
      while ((idx = lowerText.indexOf(lowerQ, pos)) !== -1) {
        if (idx > pos) {
          frag.appendChild(document.createTextNode(text.slice(pos, idx)));
        }
        const mark = document.createElement("mark");
        mark.className = "mdv-find-hit";
        mark.textContent = text.slice(idx, idx + q.length);
        frag.appendChild(mark);
        matches.push(mark);
        pos = idx + q.length;
      }
      if (pos < text.length) {
        frag.appendChild(document.createTextNode(text.slice(pos)));
      }
      node.parentNode.replaceChild(frag, node);
    });

    state.findMatches = matches;
    if (matches.length > 0) {
      state.findIndex = 0;
      focusFindMatch(0);
    } else {
      els.findCount.textContent = "0 / 0";
    }
  }

  function focusFindMatch(index) {
    if (!state.findMatches.length) return;
    state.findMatches.forEach((m) => m.classList.remove("current"));
    state.findIndex = (index + state.findMatches.length) % state.findMatches.length;
    const target = state.findMatches[state.findIndex];
    target.classList.add("current");
    target.scrollIntoView({ behavior: "smooth", block: "center" });
    els.findCount.textContent = `${state.findIndex + 1} / ${state.findMatches.length}`;
  }

  function openFindBar() {
    if (els.content.hidden) return;
    els.findBar.hidden = false;
    els.findInput.focus();
    els.findInput.select();
    if (els.findInput.value) {
      runFind(els.findInput.value);
    }
  }

  function closeFindBar() {
    els.findBar.hidden = true;
    clearFindHighlights();
  }

  /* ==================== Rendering & File Loading ==================== */

  function renderMarkdown(mdText, preserveScroll = false) {
    const prevScroll = els.mainScroll.scrollTop;
    const activeFind = !els.findBar.hidden ? els.findInput.value : "";

    state.rawMarkdown = mdText;
    els.welcome.hidden = true;
    els.content.hidden = false;

    els.content.innerHTML = marked.parse(mdText || "");
    sanitizeDOM(els.content);
    postProcessContent(els.content);
    applyDirection(els.content, state.dirMode);

    if (activeFind) {
      runFind(activeFind);
    }

    if (preserveScroll) {
      els.mainScroll.scrollTop = prevScroll;
    } else {
      els.mainScroll.scrollTop = 0;
    }
    updateActiveTOCOnScroll();
  }

  async function openFilePath(filePath, preserveScroll = false) {
    if (!filePath) return;
    try {
      const resp = await fetch(`/api/file?path=${encodeURIComponent(filePath)}`);
      const data = await resp.json();
      if (!resp.ok || data.error) {
        showToast(data.error || "Could not open file");
        return;
      }
      state.filePath = data.path;
      state.fileDir = data.dir;
      state.fileName = data.name;
      state.mtime = data.mtime;
      state.size = data.size;

      document.title = `${data.name} — MarkHarbor`;
      els.fileName.textContent = data.name;
      els.filePath.textContent = data.path;
      els.btnEdit.hidden = false;

      const newUrl = `${window.location.pathname}?file=${encodeURIComponent(data.path)}`;
      window.history.replaceState({}, "", newUrl);

      renderMarkdown(data.content, preserveScroll);
      renderSiblings(data.siblings || []);
      loadRecent();
      startPolling();
    } catch {
      showToast("Error loading file");
    }
  }

  function renderSiblings(siblings) {
    if (!siblings.length) {
      els.siblingsSection.hidden = true;
      return;
    }
    els.siblingsSection.hidden = false;
    els.siblingsList.innerHTML = "";
    siblings.forEach((f) => {
      const btn = document.createElement("button");
      btn.className = "file-item" + (f.path === state.filePath ? " active" : "");
      btn.innerHTML = `<span class="file-item-name"></span>`;
      btn.querySelector(".file-item-name").textContent = f.name;
      btn.title = f.path;
      btn.addEventListener("click", () => openFilePath(f.path));
      els.siblingsList.appendChild(btn);
    });
  }

  async function loadRecent() {
    try {
      const resp = await fetch("/api/recent");
      const data = await resp.json();
      const recent = data.recent || [];

      els.recentList.innerHTML = "";
      els.welcomeRecentList.innerHTML = "";

      if (!recent.length) {
        els.recentList.innerHTML = '<div class="empty-hint">No recent files</div>';
        els.welcomeRecent.hidden = true;
        return;
      }

      els.welcomeRecent.hidden = false;
      recent.forEach((item) => {
        const btn = document.createElement("button");
        btn.className = "file-item" + (item.path === state.filePath ? " active" : "");
        btn.innerHTML = `<span class="file-item-name"></span><span class="file-item-dir"></span>`;
        btn.querySelector(".file-item-name").textContent = item.name;
        btn.querySelector(".file-item-dir").textContent = item.dir;
        btn.title = item.path;
        btn.addEventListener("click", () => openFilePath(item.path));
        els.recentList.appendChild(btn);

        if (els.welcomeRecentList.children.length < 6) {
          const card = document.createElement("button");
          card.className = "welcome-recent-card";
          card.innerHTML = `<div><div class="file-item-name"></div><div class="file-item-dir"></div></div>`;
          card.querySelector(".file-item-name").textContent = item.name;
          card.querySelector(".file-item-dir").textContent = item.dir;
          card.addEventListener("click", () => openFilePath(item.path));
          els.welcomeRecentList.appendChild(card);
        }
      });
    } catch {
      // ignore
    }
  }

  function startPolling() {
    if (state.pollTimer) clearInterval(state.pollTimer);
    if (!state.filePath) return;
    state.pollTimer = setInterval(async () => {
      if (!state.filePath || document.hidden) return;
      try {
        const resp = await fetch(`/api/mtime?path=${encodeURIComponent(state.filePath)}`);
        const data = await resp.json();
        if (data.exists && (data.mtime !== state.mtime || data.size !== state.size)) {
          await openFilePath(state.filePath, true);
          showToast("Reloaded updated file");
        }
      } catch {
        // ignore transient errors
      }
    }, 1200);
  }

  async function pickFile() {
    try {
      const resp = await fetch("/api/pick", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dir: state.fileDir || "" }),
      });
      const data = await resp.json();
      if (data.path) {
        openFilePath(data.path);
      } else if (!data.cancelled) {
        els.fallbackInput.click();
      }
    } catch {
      els.fallbackInput.click();
    }
  }

  async function openCurrentInEditor() {
    if (!state.filePath) return;
    try {
      const resp = await fetch("/api/open-editor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: state.filePath }),
      });
      const data = await resp.json();
      if (resp.ok && data.ok) {
        showToast(`Opened in ${data.editor}`);
      } else {
        showToast(data.error || "Could not open editor");
      }
    } catch {
      showToast("Could not open editor");
    }
  }

  function openDroppedOrPickedFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      state.filePath = null;
      state.fileDir = null;
      state.fileName = file.name;
      els.btnEdit.hidden = true;
      if (state.pollTimer) clearInterval(state.pollTimer);
      document.title = `${file.name} — MarkHarbor`;
      els.fileName.textContent = file.name;
      els.filePath.textContent = "Opened via drag & drop";
      renderMarkdown(String(reader.result || ""));
    };
    reader.readAsText(file, "UTF-8");
  }

  /* ==================== UI Controls ==================== */

  function setDirMode(mode) {
    state.dirMode = mode;
    localStorage.setItem("mdv_dir", mode);
    document.querySelectorAll(".seg-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.dir === mode);
    });
    if (!els.content.hidden) {
      applyDirection(els.content, mode);
    }
  }

  function applyTheme(theme) {
    state.theme = theme;
    localStorage.setItem("mdv_theme", theme);
    document.documentElement.setAttribute("data-theme", theme);
    const icons = { light: "☀️", dark: "🌙", sepia: "📜" };
    els.themeLabel.textContent = icons[theme] || "☀️";
  }

  function cycleTheme() {
    const order = ["light", "dark", "sepia"];
    const next = order[(order.indexOf(state.theme) + 1) % order.length];
    applyTheme(next);
  }

  function applyFontSize(size) {
    state.fontSize = Math.max(12, Math.min(26, size));
    localStorage.setItem("mdv_font", String(state.fontSize));
    document.documentElement.style.setProperty("--font-size", `${state.fontSize}px`);
  }

  function toggleSidebar() {
    state.sidebarHidden = !state.sidebarHidden;
    localStorage.setItem("mdv_sidebar", state.sidebarHidden ? "hidden" : "visible");
    els.layout.classList.toggle("sidebar-hidden", state.sidebarHidden);
  }

  let toastTimer = null;
  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.hidden = true;
    }, 2000);
  }

  /* ==================== Event Bindings ==================== */

  document.getElementById("btn-open").addEventListener("click", pickFile);
  document.getElementById("btn-welcome-open").addEventListener("click", pickFile);
  document.getElementById("btn-sidebar").addEventListener("click", toggleSidebar);
  document.getElementById("btn-find").addEventListener("click", openFindBar);
  els.btnEdit.addEventListener("click", openCurrentInEditor);
  document.getElementById("btn-theme").addEventListener("click", cycleTheme);
  document.getElementById("btn-font-dec").addEventListener("click", () => applyFontSize(state.fontSize - 1));
  document.getElementById("btn-font-inc").addEventListener("click", () => applyFontSize(state.fontSize + 1));
  document.getElementById("btn-print").addEventListener("click", () => window.print());
  document.getElementById("btn-reload").addEventListener("click", () => {
    if (state.filePath) {
      openFilePath(state.filePath, true);
      showToast("Reloaded");
    }
  });

  // Find bar events
  let findDebounce = null;
  els.findInput.addEventListener("input", () => {
    clearTimeout(findDebounce);
    findDebounce = setTimeout(() => runFind(els.findInput.value), 120);
  });
  els.findInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (state.findMatches.length) {
        focusFindMatch(state.findIndex + (e.shiftKey ? -1 : 1));
      } else {
        runFind(els.findInput.value);
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeFindBar();
    }
  });
  document.getElementById("btn-find-prev").addEventListener("click", () => {
    if (state.findMatches.length) focusFindMatch(state.findIndex - 1);
  });
  document.getElementById("btn-find-next").addEventListener("click", () => {
    if (state.findMatches.length) focusFindMatch(state.findIndex + 1);
  });
  document.getElementById("btn-find-close").addEventListener("click", closeFindBar);

  document.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => setDirMode(btn.dataset.dir));
  });

  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".tab-pane").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById(`pane-${btn.dataset.tab}`).classList.add("active");
    });
  });

  els.fallbackInput.addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) openDroppedOrPickedFile(file);
    e.target.value = "";
  });

  // Drag & Drop support (only activate when dragging actual files)
  let dragDepth = 0;
  function isFileDrag(e) {
    return e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files");
  }
  window.addEventListener("dragenter", (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    dragDepth++;
    els.dropOverlay.hidden = false;
  });
  window.addEventListener("dragleave", (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) els.dropOverlay.hidden = true;
  });
  window.addEventListener("dragover", (e) => {
    if (isFileDrag(e)) e.preventDefault();
  });
  window.addEventListener("drop", (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    dragDepth = 0;
    els.dropOverlay.hidden = true;
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) openDroppedOrPickedFile(file);
  });
  els.dropOverlay.addEventListener("click", () => {
    dragDepth = 0;
    els.dropOverlay.hidden = true;
  });

  // Keyboard shortcuts
  window.addEventListener("keydown", (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "o") {
      e.preventDefault();
      pickFile();
    } else if (mod && e.key.toLowerCase() === "b") {
      e.preventDefault();
      toggleSidebar();
    } else if (mod && e.key.toLowerCase() === "f") {
      e.preventDefault();
      openFindBar();
    } else if (mod && (e.key === "=" || e.key === "+")) {
      e.preventDefault();
      applyFontSize(state.fontSize + 1);
    } else if (mod && e.key === "-") {
      e.preventDefault();
      applyFontSize(state.fontSize - 1);
    } else if (mod && e.key === "0") {
      e.preventDefault();
      applyFontSize(16);
    } else if (e.key === "Escape") {
      if (!els.updateModal.hidden) {
        e.preventDefault();
        els.updateModal.hidden = true;
      } else if (!els.findBar.hidden) {
        e.preventDefault();
        closeFindBar();
      }
    }
  });

  /* ==================== In-App Updates Modal & Checker ==================== */

  let updateInfo = null;
  const UPDATE_CACHE_KEY = "mdv_update_cache_v1";
  const UPDATE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

  function renderUpdateBadge(info) {
    updateInfo = info;
    if (info && info.has_update && info.latest) {
      els.btnUpdate.textContent = `↑ v${info.latest}`;
      els.btnUpdate.title = `Update available: v${info.current} → v${info.latest}`;
      els.btnUpdate.hidden = false;
    } else {
      els.btnUpdate.hidden = true;
    }
  }

  function renderUpdateModal(info) {
    if (!info) return;
    els.updateVerLine.textContent = `Current version: v${info.current}`;
    els.updateStatus.className = "update-status";
    els.btnModalInstall.hidden = true;
    els.btnModalRestart.hidden = true;
    els.updateNotes.hidden = true;

    if (info.offline) {
      els.updateStatus.textContent = "Could not reach GitHub Releases (offline or no releases published yet).";
      return;
    }
    if (info.has_update) {
      els.updateStatus.classList.add("available");
      els.updateStatus.textContent = `New version available: v${info.current} → v${info.latest}`;
      if (info.notes) {
        els.updateNotes.textContent = info.notes;
        els.updateNotes.hidden = false;
      }
      if (info.is_git_repo) {
        els.btnModalInstall.textContent = `Update to v${info.latest}`;
        els.btnModalInstall.hidden = false;
      } else if (info.platform === "windows" && info.win_exe_url) {
        els.btnModalInstall.textContent = `Download v${info.latest} (.exe)`;
        els.btnModalInstall.hidden = false;
      } else if (info.deb_url) {
        els.btnModalInstall.textContent = `Download v${info.latest} (.deb)`;
        els.btnModalInstall.hidden = false;
      }
    } else {
      els.updateStatus.classList.add("ok");
      els.updateStatus.textContent = `You are on the latest version (v${info.current}) ✓`;
    }
  }

  async function fetchUpdateInfo(force = false) {
    if (!force) {
      try {
        const cached = JSON.parse(localStorage.getItem(UPDATE_CACHE_KEY) || "null");
        if (cached && Date.now() - cached.ts < UPDATE_TTL_MS && cached.info) {
          renderUpdateBadge(cached.info);
          return cached.info;
        }
      } catch {
        // ignore cache parse errors
      }
    }
    try {
      const resp = await fetch("/api/check-update");
      if (!resp.ok) return null;
      const info = await resp.json();
      if (!info.offline) {
        localStorage.setItem(UPDATE_CACHE_KEY, JSON.stringify({ ts: Date.now(), info }));
      }
      renderUpdateBadge(info);
      return info;
    } catch {
      return null;
    }
  }

  async function openUpdateModal(forceCheck = true) {
    els.updateModal.hidden = false;
    els.updateStatus.className = "update-status";
    els.updateStatus.textContent = "Checking GitHub Releases...";
    els.updateNotes.hidden = true;
    els.btnModalInstall.hidden = true;
    els.btnModalRestart.hidden = true;
    els.btnModalCheck.disabled = true;

    const info = await fetchUpdateInfo(forceCheck);
    els.btnModalCheck.disabled = false;
    if (info) {
      renderUpdateModal(info);
    } else {
      els.updateStatus.textContent = "Could not check for updates right now.";
    }
  }

  els.btnCheckUpdate.addEventListener("click", () => openUpdateModal(true));
  els.btnUpdate.addEventListener("click", () => openUpdateModal(false));
  document.getElementById("btn-modal-close").addEventListener("click", () => {
    els.updateModal.hidden = true;
  });
  els.updateModal.addEventListener("click", (e) => {
    if (e.target === els.updateModal) els.updateModal.hidden = true;
  });
  els.btnModalCheck.addEventListener("click", () => openUpdateModal(true));
  els.btnModalReleases.addEventListener("click", () => {
    const url = (updateInfo && updateInfo.release_url) || "https://github.com/azmykn/MarkHarbor/releases";
    window.open(url, "_blank", "noopener");
  });

  els.btnModalInstall.addEventListener("click", async () => {
    if (!updateInfo) return;
    if (!updateInfo.is_git_repo) {
      const dl =
        updateInfo.platform === "windows"
          ? updateInfo.win_exe_url || updateInfo.release_url
          : updateInfo.deb_url || updateInfo.release_url;
      window.open(dl, "_blank", "noopener");
      return;
    }
    els.btnModalInstall.disabled = true;
    els.btnModalCheck.disabled = true;
    els.btnModalInstall.textContent = "Updating...";
    els.updateStatus.className = "update-status";
    els.updateStatus.textContent = "Pulling latest release and reinstalling...";
    try {
      const resp = await fetch("/api/apply-update", { method: "POST" });
      const data = await resp.json();
      if (resp.ok && data.ok) {
        localStorage.removeItem(UPDATE_CACHE_KEY);
        els.btnUpdate.hidden = true;
        els.btnModalInstall.hidden = true;
        els.btnModalRestart.hidden = false;
        els.updateStatus.className = "update-status ok";
        els.updateStatus.textContent = `Updated to v${updateInfo.latest} successfully! Click "Restart MarkHarbor" to apply.`;
      } else {
        els.updateStatus.textContent = data.error || "Update failed.";
        els.btnModalInstall.textContent = `Update to v${updateInfo.latest}`;
      }
    } catch {
      els.updateStatus.textContent = "Update failed.";
      els.btnModalInstall.textContent = `Update to v${updateInfo.latest}`;
    } finally {
      els.btnModalInstall.disabled = false;
      els.btnModalCheck.disabled = false;
    }
  });

  els.btnModalRestart.addEventListener("click", async () => {
    els.btnModalRestart.disabled = true;
    els.btnModalRestart.textContent = "Restarting...";
    try {
      await fetch("/api/restart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ file: state.filePath || "" }),
      });
    } catch {
      window.location.reload();
    }
  });

  // Initialize UI
  applyTheme(state.theme);
  applyFontSize(state.fontSize);
  setDirMode(state.dirMode);
  if (state.sidebarHidden) {
    els.layout.classList.add("sidebar-hidden");
  }
  loadRecent();
  setTimeout(() => fetchUpdateInfo(false), 1500);

  // Open initial file from query string
  const params = new URLSearchParams(window.location.search);
  const initialFile = params.get("file");
  if (initialFile) {
    openFilePath(initialFile);
  }
})();
