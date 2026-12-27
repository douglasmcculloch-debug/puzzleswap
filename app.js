/* ==========================================================
   PuzzleSwap — Family Puzzle Library & Lending Circle
   Powered by Supabase (Auth, Postgres, Storage) + In-Browser OCR
   ========================================================== */

(() => {
  const SUPABASE_URL = "https://ekougigdiadipulwhowv.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_l-PhGNzDt9WybWR761XIGQ_wvYXogdG";

  const sb = window.supabase
    ? window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY)
    : null;

  const KNOWN_BRANDS = [
    { match: /liberty\s*puzzles?|classic\s+wooden\s+jigsaw\s+puzzles?/i, name: "Liberty Puzzles" },
    { match: /\bpar\s*(puzzles?|co\.?|company)?\b/i, name: "Par" },
    { match: /ravensburger/i, name: "Ravensburger" },
    { match: /wentworth/i, name: "Wentworth" },
    { match: /artifact\s*puzzles?/i, name: "Artifact Puzzles" },
    { match: /stave\s*puzzles?/i, name: "Stave Puzzles" },
    { match: /nautilus\s*puzzles?/i, name: "Nautilus Puzzles" },
    { match: /cobble\s*hill/i, name: "Cobble Hill" },
    { match: /buffalo\s*games?/i, name: "Buffalo Games" },
    { match: /springbok/i, name: "Springbok" },
    { match: /galison/i, name: "Galison" },
    { match: /mudpuppy/i, name: "Mudpuppy" },
    { match: /white\s*mountain/i, name: "White Mountain" },
    { match: /pomegranate/i, name: "Pomegranate" },
    { match: /eurographics/i, name: "Eurographics" },
    { match: /new\s*york\s*puzzle\s*co/i, name: "New York Puzzle Company" },
    { match: /cavallini/i, name: "Cavallini & Co." },
    { match: /eeboo/i, name: "eeBoo" },
    { match: /magic\s*puzzle\s*co/i, name: "Magic Puzzle Company" },
    { match: /ceaco/i, name: "Ceaco" },
    { match: /dowdle/i, name: "Dowdle" },
    { match: /masterpieces/i, name: "MasterPieces" },
    { match: /clementoni/i, name: "Clementoni" },
    { match: /educa/i, name: "Educa" },
    { match: /heye/i, name: "Heye" },
    { match: /schmidt/i, name: "Schmidt" },
    { match: /sunsout/i, name: "SunsOut" },
    { match: /trefl/i, name: "Trefl" },
    { match: /werkshoppe/i, name: "WerkShoppe" },
    { match: /blue\s*kazoo/i, name: "Blue Kazoo" },
    { match: /cloudberries/i, name: "Cloudberries" },
    { match: /jiggy/i, name: "JIGGY" },
    { match: /piecework/i, name: "Piecework" },
    { match: /reverie\s*puzzles?/i, name: "Reverie" }
  ];

  let currentUser = null;
  let currentProfile = null;
  let authMode = "signin";

  let puzzles = [];
  let borrowRequests = [];
  let activeDetailId = null;

  let ui = {
    filter: "all",
    artistFilter: "",
    search: "",
    sort: "newest",
    bulkMode: false,
    selectedIds: new Set(),
    formPhotos: [], // [{ url, file? }]
    ocrBusy: false
  };

  /* ---------------- Helpers ---------------- */
  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function userEmailLower() {
    return (currentUser?.email || "").toLowerCase();
  }

  function userDisplayName() {
    return (
      currentProfile?.display_name ||
      currentUser?.user_metadata?.display_name ||
      currentUser?.email?.split("@")[0] ||
      "Family Member"
    );
  }

  function isOwnerOrAdmin(puzzle) {
    if (!currentUser || !puzzle) return false;
    if (currentProfile?.role === "admin") return true;
    return (
      puzzle.owner_id === currentUser.id ||
      (puzzle.owner_email || "").toLowerCase() === userEmailLower()
    );
  }

  function avgRating(puzzle) {
    const ratings = puzzle?.difficulty_ratings || {};
    const vals = Object.values(ratings).map(Number).filter((n) => n >= 1 && n <= 5);
    if (!vals.length) return null;
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    return Math.round(avg * 10) / 10;
  }

  function statusLabel(st) {
    if (st === "requested") return "● Requested";
    if (st === "checked_out") return "● Checked Out";
    return "● Available";
  }

  function formatDatePretty(isoOrDate) {
    if (!isoOrDate) return "—";
    const s = String(isoOrDate).slice(0, 10);
    const parts = s.split("-");
    if (parts.length !== 3) return isoOrDate;
    const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  }

  function formatTimeAgo(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), 2800);
  }

  /* ---------------- Image Compression + Upload ---------------- */
  function compressImageFile(file, maxDim = 1400, quality = 0.84) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Could not read image"));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("Invalid image file"));
        img.onload = () => {
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            if (width >= height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, width, height);
          canvas.toBlob(
            (blob) => {
              if (!blob) return reject(new Error("Image compression failed"));
              resolve(blob);
            },
            "image/jpeg",
            quality
          );
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  async function uploadPhotoToSupabase(file) {
    const blob = await compressImageFile(file);
    const key = `${currentUser.id}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`;
    const { error } = await sb.storage
      .from("puzzle-photos")
      .upload(key, blob, { contentType: "image/jpeg", upsert: false });
    if (error) throw error;
    const { data } = sb.storage.from("puzzle-photos").getPublicUrl(key);
    return data.publicUrl;
  }

  /* ---------------- In-Browser Box Photo OCR (Tesseract.js) ---------------- */
  function prepareImageForOcr(source) {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onerror = () => resolve(source);
      img.onload = () => {
        const targetW = Math.min(2000, Math.max(img.width, 1200));
        const scale = targetW / img.width;
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        ctx.filter = "contrast(1.22) saturate(0.2)";
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas);
      };
      if (source instanceof Blob || source instanceof File) {
        img.src = URL.createObjectURL(source);
      } else {
        img.src = source;
      }
    });
  }

  function parsePuzzleOcrText(rawText) {
    const text = String(rawText || "").replace(/\r/g, "\n");
    const lines = text
      .split("\n")
      .map((l) => l.replace(/[|_=~`]+/g, " ").replace(/\s+/g, " ").trim())
      .filter((l) => l.length >= 2);

    const joined = lines.join("\n");
    const result = {
      name: "",
      brand: "",
      artist: "",
      piece_count: "",
      completed_size: "",
      notes: ""
    };

    // 1. Brand detection
    for (const b of KNOWN_BRANDS) {
      if (b.match.test(joined)) {
        result.brand = b.name;
        break;
      }
    }
    if (/classic\s+wooden\s+jigsaw\s+puzzles?/i.test(joined)) {
      result.notes = "Classic Wooden Jigsaw Puzzles";
    }

    // 2. Piece count (e.g., "488 pieces", "1,000 pcs", "500-piece", "1023 pc")
    const pcMatch =
      joined.match(/\b(\d{2,5}(?:,\d{3})?)\s*[-]?\s*(?:pieces?|pcs\.?|pc\.?|teil(?:e)?|pi[eè]ces?)\b/i) ||
      joined.match(/\b(?:pieces?|pcs)\s*[:#-]?\s*(\d{2,5})\b/i);
    if (pcMatch) {
      const n = parseInt(pcMatch[1].replace(/,/g, ""), 10);
      if (n >= 20 && n <= 50000) result.piece_count = String(n);
    }

    // 3. Completed size (e.g., 15.5" x 19", 14.75" x 14.75", 27 x 20 in, 50 x 70 cm)
    const sizeMatch =
      joined.match(/(\d+(?:\.\d+)?)\s*(?:"|''|”|in\.?|inches)?\s*[x×X]\s*(\d+(?:\.\d+)?)\s*(?:"|''|”|in\.?|inches|cm|mm)/i) ||
      joined.match(/(\d+(?:\.\d+)?)\s*["”]\s*[x×X]\s*(\d+(?:\.\d+)?)/i);
    if (sizeMatch) {
      const unit = /cm/i.test(sizeMatch[0]) ? "cm" : /mm/i.test(sizeMatch[0]) ? "mm" : "inches";
      result.completed_size = `${sizeMatch[1]} x ${sizeMatch[2]} ${unit}`;
    }

    // 4. Liberty Puzzles & standard label format:
    //    "Rhino, Sue Coccia, 15.5" x 19" 488 pieces"
    //    "Sugar Skull, by Sue Coccia 324 pieces"
    //    "Pear Tree, Gustav Klimt 14.75" x 14.75" 469 pieces"
    const labelLine = lines.find(
      (l) => /,/.test(l) && (/\b\d{2,5}\s*(?:pieces?|pcs)/i.test(l) || /\d+(?:\.\d+)?\s*["”']?\s*[x×X]\s*\d+/i.test(l))
    );
    if (labelLine) {
      const cleanedLabel = labelLine
        .replace(/\d+(?:\.\d+)?\s*(?:"|''|”|in\.?|inches|cm)?\s*[x×X]\s*\d+(?:\.\d+)?\s*(?:"|''|”|in\.?|inches|cm)?/gi, "")
        .replace(/\b\d{2,5}\s*(?:pieces?|pcs\.?)\b/gi, "")
        .replace(/\s+/g, " ")
        .trim()
        .replace(/[,.\-\s]+$/, "");

      const commaParts = cleanedLabel.split(",").map((s) => s.trim()).filter(Boolean);
      if (commaParts.length >= 2) {
        result.name = commaParts[0];
        result.artist = commaParts[1].replace(/^by\s+/i, "").trim();
      } else if (commaParts.length === 1) {
        result.name = commaParts[0];
      }
    }

    // 5. Explicit "by <Artist>" / "Artwork by <Artist>" pattern
    if (!result.artist) {
      const byMatch = joined.match(/(?:artwork|art|painting|illustrated|illustration|photo(?:graphy)?|designed)?\s*\bby\s+([A-Z][a-zA-Z.'-]+(?:\s+[A-Z][a-zA-Z.'-]+){1,2})/);
      if (byMatch) {
        result.artist = byMatch[1].trim();
      }
    }

    // 6. Fallback Title from cleanest prominent box line
    if (!result.name) {
      const skipRe = /^(classic\s+wooden|jigsaw|puzzle|made\s+in|warning|choking|ages?\s+\d|www\.|http|©|\d+\s*(?:pieces?|pcs))/i;
      const candidateLine = lines.find((l) => {
        if (l.length < 3 || l.length > 60) return false;
        if (skipRe.test(l)) return false;
        if (result.brand && l.toLowerCase() === result.brand.toLowerCase()) return false;
        if (result.artist && l.toLowerCase() === result.artist.toLowerCase()) return false;
        if (/^\d[\d\s."x×'-]*$/i.test(l)) return false;
        return /[a-zA-Z]{3,}/.test(l);
      });
      if (candidateLine) {
        result.name = candidateLine
          .replace(/\b\d{2,5}\s*(?:pieces?|pcs\.?)\b/gi, "")
          .replace(/\s+/g, " ")
          .trim()
          .replace(/[,.\-\s]+$/, "");
      }
    }

    return result;
  }

  async function runBoxOcr(overwriteEmptyOnly = true) {
    if (!window.Tesseract) {
      showToast("OCR engine still loading — try again in a second.");
      return;
    }
    if (!ui.formPhotos.length || ui.ocrBusy) return;

    ui.ocrBusy = true;
    const btn = document.getElementById("runOcrBtn");
    const statusEl = document.getElementById("ocrStatusText");
    const progWrap = document.getElementById("ocrProgressWrap");
    const progBar = document.getElementById("ocrProgressBar");
    const rawDetails = document.getElementById("ocrRawDetails");
    const rawPre = document.getElementById("ocrRawText");

    btn.disabled = true;
    progWrap.classList.remove("hidden");
    progBar.style.width = "10%";
    statusEl.textContent = "Reading puzzle box text…";

    try {
      let combinedText = "";
      const total = ui.formPhotos.length;

      for (let i = 0; i < total; i++) {
        const item = ui.formPhotos[i];
        statusEl.textContent = `Scanning photo ${i + 1} of ${total}…`;
        const prepared = await prepareImageForOcr(item.file || item.url);
        const res = await window.Tesseract.recognize(prepared, "eng", {
          logger: (m) => {
            if (m.status === "recognizing text" && typeof m.progress === "number") {
              const overall = Math.round(((i + m.progress) / total) * 100);
              progBar.style.width = `${Math.max(12, overall)}%`;
              statusEl.textContent = `Scanning photo ${i + 1}/${total} (${overall}%)…`;
            }
          }
        });
        if (res?.data?.text) combinedText += "\n" + res.data.text;
      }

      const parsed = parsePuzzleOcrText(combinedText);
      const setField = (id, val) => {
        if (!val) return false;
        const el = document.getElementById(id);
        if (!overwriteEmptyOnly || !el.value.trim()) {
          el.value = val;
          return true;
        }
        return false;
      };

      const filled = [];
      if (setField("pFieldName", parsed.name)) filled.push("Name");
      if (setField("pFieldBrand", parsed.brand)) filled.push("Brand");
      if (setField("pFieldArtist", parsed.artist)) filled.push("Artist");
      if (setField("pFieldPieces", parsed.piece_count)) filled.push("Pieces");
      if (setField("pFieldSize", parsed.completed_size)) filled.push("Size");
      if (setField("pFieldNotes", parsed.notes)) filled.push("Notes");

      rawPre.textContent = combinedText.trim() || "(No readable text detected — you can type details below)";
      rawDetails.classList.remove("hidden");
      progBar.style.width = "100%";

      if (filled.length) {
        statusEl.textContent = `Auto-filled: ${filled.join(", ")}`;
        showToast(`Box scanned! Auto-filled ${filled.join(", ")}`);
      } else {
        statusEl.textContent = "Scan complete — review or enter details below";
      }
    } catch (err) {
      statusEl.textContent = "OCR could not read image — enter details manually.";
      showToast(`OCR notice: ${err.message || "Enter details manually"}`);
    } finally {
      ui.ocrBusy = false;
      btn.disabled = false;
      setTimeout(() => progWrap.classList.add("hidden"), 900);
    }
  }

  async function scanMissingArtists() {
    if (!window.Tesseract) {
      showToast("OCR engine still loading…");
      return;
    }
    const targets = puzzles.filter((p) => p.photo_url && !p.artist);
    if (!targets.length) {
      showToast("Every puzzle with a photo already has an artist!");
      return;
    }
    const btn = document.getElementById("scanArtistsBtn");
    btn.disabled = true;
    btn.textContent = `✨ Scanning 0/${targets.length}…`;
    let updated = 0;

    try {
      for (let i = 0; i < targets.length; i++) {
        btn.textContent = `✨ Scanning ${i + 1}/${targets.length}…`;
        const p = targets[i];
        try {
          const prepared = await prepareImageForOcr(p.photo_url);
          const res = await window.Tesseract.recognize(prepared, "eng");
          const parsed = parsePuzzleOcrText(res?.data?.text || "");
          if (parsed.artist) {
            const { error } = await sb.from("puzzles").update({ artist: parsed.artist }).eq("id", p.id);
            if (!error) {
              p.artist = parsed.artist;
              updated++;
            }
          }
        } catch {
          // skip individual failure
        }
      }
      renderAll();
      showToast(updated ? `Found & updated ${updated} artist(s)!` : "No additional artists detected on box photos.");
    } finally {
      btn.disabled = false;
      btn.textContent = "✨ Scan Artists";
    }
  }

  /* ---------------- Auth & Data Loading ---------------- */
  function showAuthMsg(msg, ok = false) {
    const el = document.getElementById("authMsg");
    if (!msg) {
      el.classList.add("hidden");
      return;
    }
    el.textContent = msg;
    el.classList.toggle("ok", ok);
    el.classList.remove("hidden");
  }

  function setSignedInUI(signedIn) {
    document.getElementById("authOverlay").classList.toggle("hidden", signedIn);
  }

  async function ensureProfile() {
    if (!currentUser) return;
    const { data } = await sb.from("profiles").select("*").eq("id", currentUser.id).maybeSingle();
    if (data) {
      currentProfile = data;
      return;
    }
    const fallbackName =
      currentUser.user_metadata?.display_name ||
      currentUser.email?.split("@")[0] ||
      "Family Member";
    const { data: created } = await sb
      .from("profiles")
      .insert({
        id: currentUser.id,
        email: currentUser.email.toLowerCase(),
        display_name: fallbackName
      })
      .select()
      .maybeSingle();
    currentProfile = created || { id: currentUser.id, email: currentUser.email, display_name: fallbackName, role: "user" };
  }

  async function loadAllData() {
    if (!sb || !currentUser) return;
    await ensureProfile();

    const [pRes, rRes] = await Promise.all([
      sb.from("puzzles").select("*").order("created_at", { ascending: false }),
      sb.from("borrow_requests").select("*").order("created_at", { ascending: false })
    ]);

    if (pRes.error) {
      showToast(`Load failed: ${pRes.error.message}`);
      return;
    }
    puzzles = pRes.data || [];
    borrowRequests = rRes.data || [];
    renderAll();
    if (activeDetailId) {
      const stillExists = puzzles.find((p) => p.id === activeDetailId);
      if (stillExists) renderDetailModal(stillExists);
    }
  }

  async function initAuth() {
    if (!sb) {
      showToast("Supabase SDK failed to load.");
      return;
    }
    const { data } = await sb.auth.getSession();
    if (data?.session?.user) {
      currentUser = data.session.user;
      setSignedInUI(true);
      await loadAllData();
    } else {
      setSignedInUI(false);
    }

    sb.auth.onAuthStateChange(async (event, session) => {
      if (event === "PASSWORD_RECOVERY") {
        currentUser = session?.user || null;
        openRecoveryForm();
        return;
      }
      const prevId = currentUser?.id || null;
      currentUser = session?.user || null;
      if (currentUser) {
        closeRecoveryForm();
        setSignedInUI(true);
        if (currentUser.id !== prevId) await loadAllData();
      } else {
        puzzles = [];
        borrowRequests = [];
        currentProfile = null;
        setSignedInUI(false);
        renderAll();
      }
    });

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && currentUser) loadAllData();
    });
  }

  function openRecoveryForm() {
    document.getElementById("recoveryPassword").value = "";
    document.getElementById("recoveryPassword").type = "password";
    document.getElementById("recoveryMsg").classList.add("hidden");
    document.getElementById("authForm").classList.add("hidden");
    document.getElementById("authTabs").classList.add("hidden");
    document.getElementById("recoveryForm").classList.remove("hidden");
    document.getElementById("authOverlay").classList.remove("hidden");
  }

  function closeRecoveryForm() {
    document.getElementById("recoveryForm").classList.add("hidden");
    document.getElementById("authForm").classList.remove("hidden");
    document.getElementById("authTabs").classList.remove("hidden");
  }

  /* ---------------- Render Library Grid ---------------- */
  function getFilteredPuzzles() {
    const q = ui.search.trim().toLowerCase();
    const myEmail = userEmailLower();

    let list = puzzles.filter((p) => {
      if (ui.filter === "completed") {
        const done = Array.isArray(p.completed_by) ? p.completed_by : [];
        if (!done.length) return false;
      } else if (ui.filter !== "all") {
        if (p.status !== ui.filter) return false;
      }

      if (ui.artistFilter) {
        if ((p.artist || "").toLowerCase() !== ui.artistFilter.toLowerCase()) return false;
      }

      if (q) {
        const hay = `${p.name} ${p.brand} ${p.artist} ${p.owner_name} ${p.borrower_name || ""} ${p.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (ui.sort === "name") return (a.name || "").localeCompare(b.name || "");
      if (ui.sort === "piecesDesc") return (Number(b.piece_count) || 0) - (Number(a.piece_count) || 0);
      if (ui.sort === "piecesAsc") return (Number(a.piece_count) || 999999) - (Number(b.piece_count) || 999999);
      if (ui.sort === "ratingDesc") return (avgRating(b) || 0) - (avgRating(a) || 0);
      return new Date(b.created_at) - new Date(a.created_at);
    });

    return list;
  }

  function renderNotificationsBadge() {
    const myEmail = userEmailLower();
    const pendingIncoming = borrowRequests.filter(
      (r) => (r.owner_email || "").toLowerCase() === myEmail && r.status === "pending"
    ).length;
    const badge = document.getElementById("notifCountBadge");
    badge.textContent = String(pendingIncoming);
    badge.classList.toggle("hidden", pendingIncoming === 0);
  }

  function renderLibrary() {
    const grid = document.getElementById("puzzleGrid");
    const empty = document.getElementById("emptyState");
    const countEl = document.getElementById("collectionCountText");
    const filtered = getFilteredPuzzles();

    countEl.textContent = `${puzzles.length} puzzle${puzzles.length === 1 ? "" : "s"} in the collection`;

    // Artist chip
    const artistChip = document.getElementById("artistFilterChip");
    if (ui.artistFilter) {
      document.getElementById("artistFilterText").textContent = `Artist: ${ui.artistFilter}`;
      artistChip.classList.remove("hidden");
    } else {
      artistChip.classList.add("hidden");
    }

    // Bulk bar
    document.getElementById("bulkBar").classList.toggle("hidden", !ui.bulkMode);
    document.getElementById("bulkEditToggleBtn").classList.toggle("active", ui.bulkMode);
    document.getElementById("bulkSelectedCount").textContent = `${ui.selectedIds.size} selected`;

    // Filter pill active state
    document.querySelectorAll("#filterBar .filter-pill[data-filter]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.filter === ui.filter);
    });

    grid.innerHTML = "";
    empty.classList.toggle("hidden", filtered.length > 0);
    if (!filtered.length && puzzles.length > 0) {
      empty.querySelector("h3").textContent = "No puzzles match that filter";
      empty.querySelector("p").textContent = "Try clearing your search or switching back to All.";
    } else if (!puzzles.length) {
      empty.querySelector("h3").textContent = "Your family puzzle library is ready!";
      empty.querySelector("p").innerHTML =
        "Click <strong>+ Add Puzzle</strong> to snap or upload a photo of any puzzle box — built-in OCR will automatically read the title, artist, brand, piece count, and finished size for you.";
    }

    filtered.forEach((p) => {
      const doneArr = Array.isArray(p.completed_by) ? p.completed_by : [];
      const rating = avgRating(p);
      const isSelected = ui.selectedIds.has(p.id);

      const card = document.createElement("article");
      card.className = "puzzle-card" + (isSelected ? " selected" : "");
      card.innerHTML = `
        <div class="card-photo-wrap">
          ${p.photo_url
            ? `<img class="card-photo" src="${escapeHtml(p.photo_url)}" alt="${escapeHtml(p.name)}" loading="lazy" />`
            : `<div class="card-photo-fallback" aria-hidden="true">🧩</div>`}
          ${ui.bulkMode
            ? `<span class="card-bulk-check">${isSelected ? "✓" : ""}</span>`
            : doneArr.length > 0
              ? `<span class="card-badge-done">✓ Done</span>`
              : ""}
          <span class="card-status-pill status-${escapeHtml(p.status)}">${statusLabel(p.status)}</span>
        </div>
        <div class="card-content">
          <h3 class="card-title">${escapeHtml(p.name)}</h3>
          ${p.artist ? `<button type="button" class="card-artist-btn" data-artist="${escapeHtml(p.artist)}">🎨 ${escapeHtml(p.artist)}</button>` : ""}
          ${p.brand ? `<div class="card-meta-line">🏷 ${escapeHtml(p.brand)}</div>` : ""}
          ${p.piece_count ? `<div class="card-meta-line">${Number(p.piece_count).toLocaleString()} pieces</div>` : ""}
          <div class="card-owner">Owner: ${escapeHtml(p.owner_name || p.owner_email)}</div>
          ${(doneArr.length > 0 || rating !== null) ? `
            <div class="card-bottom-row">
              <span class="completed-count-text">${doneArr.length > 0 ? `${doneArr.length} completed` : ""}</span>
              ${rating !== null ? `<span class="rating-badge">★ ${rating.toFixed(1)}</span>` : ""}
            </div>
          ` : ""}
        </div>
      `;

      const artistBtn = card.querySelector(".card-artist-btn");
      if (artistBtn) {
        artistBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          ui.artistFilter = p.artist;
          renderLibrary();
        });
      }

      card.addEventListener("click", () => {
        if (ui.bulkMode) {
          if (ui.selectedIds.has(p.id)) ui.selectedIds.delete(p.id);
          else ui.selectedIds.add(p.id);
          renderLibrary();
        } else {
          openDetailModal(p);
        }
      });

      grid.appendChild(card);
    });
  }

  function renderAll() {
    renderNotificationsBadge();
    renderLibrary();
  }

  /* ---------------- Puzzle Detail Modal ---------------- */
  async function openDetailModal(puzzle) {
    activeDetailId = puzzle.id;
    document.getElementById("borrowRequestForm").classList.add("hidden");
    document.getElementById("borrowMessageInput").value = "";
    renderDetailModal(puzzle);
    document.getElementById("detailBackdrop").classList.remove("hidden");
    await loadComments(puzzle.id);
  }

  function renderDetailModal(p) {
    const photos = Array.isArray(p.photo_urls) && p.photo_urls.length
      ? p.photo_urls
      : p.photo_url
        ? [p.photo_url]
        : [];

    const heroImg = document.getElementById("detailHeroImg");
    const heroPlaceholder = document.getElementById("detailHeroPlaceholder");
    const thumbsEl = document.getElementById("detailThumbs");

    if (photos.length) {
      heroImg.src = photos[0];
      heroImg.classList.remove("hidden");
      heroPlaceholder.classList.add("hidden");
    } else {
      heroImg.classList.add("hidden");
      heroPlaceholder.classList.remove("hidden");
    }

    if (photos.length > 1) {
      thumbsEl.classList.remove("hidden");
      thumbsEl.innerHTML = "";
      photos.forEach((url, idx) => {
        const im = document.createElement("img");
        im.src = url;
        im.className = "detail-thumb" + (idx === 0 ? " active" : "");
        im.alt = `Box photo ${idx + 1}`;
        im.addEventListener("click", () => {
          heroImg.src = url;
          thumbsEl.querySelectorAll(".detail-thumb").forEach((t) => t.classList.remove("active"));
          im.classList.add("active");
        });
        thumbsEl.appendChild(im);
      });
    } else {
      thumbsEl.classList.add("hidden");
    }

    const statusPill = document.getElementById("detailStatusPill");
    statusPill.className = `status-pill status-${p.status}`;
    statusPill.textContent = statusLabel(p.status);

    document.getElementById("detailTitle").textContent = p.name;
    document.getElementById("detailSubtitle").textContent = [p.artist, p.brand].filter(Boolean).join(" · ");

    const canManage = isOwnerOrAdmin(p);
    document.getElementById("detailDeleteBtn").classList.toggle("hidden", !canManage);

    document.getElementById("detailOwner").textContent = p.owner_name || p.owner_email || "—";
    document.getElementById("detailPieces").textContent = p.piece_count ? `${Number(p.piece_count).toLocaleString()} pieces` : "—";
    document.getElementById("detailSize").textContent = p.completed_size || "—";
    document.getElementById("detailBorrower").textContent = p.borrower_name || p.borrower_email || "—";
    document.getElementById("detailDateBorrowed").textContent = p.date_borrowed ? formatDatePretty(p.date_borrowed) : "—";

    const rating = avgRating(p);
    document.getElementById("detailRatingDisplay").textContent = rating !== null ? `★ ${rating.toFixed(1)} / 5` : "Not rated yet";
    document.getElementById("detailNotes").textContent = p.notes || "—";

    // Completed toggle
    const myEmail = userEmailLower();
    const doneArr = Array.isArray(p.completed_by) ? p.completed_by : [];
    const iDone = doneArr.map((e) => e.toLowerCase()).includes(myEmail);
    const doneBtn = document.getElementById("detailCompletedBtn");
    doneBtn.classList.toggle("is-done", iDone);
    document.getElementById("detailCompletedIcon").textContent = iDone ? "✓" : "○";
    document.getElementById("detailCompletedLabel").textContent = iDone ? "Completed by me" : "Mark as completed by me";
    document.getElementById("detailCompletedCount").textContent =
      doneArr.length ? `${doneArr.length} family member${doneArr.length === 1 ? "" : "s"} completed` : "";

    // Star rating picker
    const myRating = Number((p.difficulty_ratings || {})[myEmail] || 0);
    document.querySelectorAll("#detailStarPicker .star-btn").forEach((btn) => {
      btn.classList.toggle("lit", Number(btn.dataset.star) <= myRating);
    });

    // Borrow / Owner Action Buttons
    const actionArea = document.getElementById("borrowActionArea");
    actionArea.innerHTML = "";
    const pendingReq = borrowRequests.find((r) => r.puzzle_id === p.id && r.status === "pending");

    if (p.status === "available") {
      if (canManage) {
        const noteBtn = document.createElement("button");
        noteBtn.type = "button";
        noteBtn.className = "btn-outline btn-full";
        noteBtn.textContent = "This is your puzzle (Available for family to request)";
        noteBtn.addEventListener("click", () => openPuzzleForm(p));
        actionArea.appendChild(noteBtn);
      } else {
        const reqBtn = document.createElement("button");
        reqBtn.type = "button";
        reqBtn.className = "btn-primary btn-full";
        reqBtn.textContent = "Request to Borrow";
        reqBtn.addEventListener("click", () => {
          document.getElementById("borrowRequestForm").classList.remove("hidden");
          document.getElementById("borrowMessageInput").focus();
        });
        actionArea.appendChild(reqBtn);
      }
    } else if (p.status === "requested") {
      if (canManage && pendingReq) {
        const approveBtn = document.createElement("button");
        approveBtn.type = "button";
        approveBtn.className = "btn-primary";
        approveBtn.style.flex = "1";
        approveBtn.textContent = `Approve & Check Out to ${pendingReq.requester_name}`;
        approveBtn.addEventListener("click", () => approveBorrowRequest(pendingReq));

        const declineBtn = document.createElement("button");
        declineBtn.type = "button";
        declineBtn.className = "btn-outline";
        declineBtn.textContent = "Decline";
        declineBtn.addEventListener("click", () => declineBorrowRequest(pendingReq));

        actionArea.append(approveBtn, declineBtn);
      } else if (pendingReq && (pendingReq.requester_email || "").toLowerCase() === myEmail) {
        const cancelBtn = document.createElement("button");
        cancelBtn.type = "button";
        cancelBtn.className = "btn-outline btn-full";
        cancelBtn.textContent = "Request Pending — Cancel My Request";
        cancelBtn.addEventListener("click", () => cancelMyBorrowRequest(pendingReq));
        actionArea.appendChild(cancelBtn);
      } else {
        const infoBtn = document.createElement("button");
        infoBtn.type = "button";
        infoBtn.className = "btn-outline btn-full";
        infoBtn.disabled = true;
        infoBtn.textContent = "Currently Requested by Another Family Member";
        actionArea.appendChild(infoBtn);
      }
    } else if (p.status === "checked_out") {
      const isBorrower = (p.borrower_email || "").toLowerCase() === myEmail;
      if (canManage || isBorrower) {
        const retBtn = document.createElement("button");
        retBtn.type = "button";
        retBtn.className = "btn-primary btn-full";
        retBtn.textContent = "Mark Puzzle as Returned (Available)";
        retBtn.addEventListener("click", () => markPuzzleReturned(p));
        actionArea.appendChild(retBtn);
      } else {
        const outBtn = document.createElement("button");
        outBtn.type = "button";
        outBtn.className = "btn-outline btn-full";
        outBtn.disabled = true;
        outBtn.textContent = `Checked out to ${p.borrower_name || "a family member"}`;
        actionArea.appendChild(outBtn);
      }
    }
  }

  async function loadComments(puzzleId) {
    const list = document.getElementById("commentsList");
    list.innerHTML = `<div style="font-size:0.8rem;color:var(--text-muted)">Loading comments…</div>`;
    const { data, error } = await sb
      .from("puzzle_comments")
      .select("*")
      .eq("puzzle_id", puzzleId)
      .order("created_at", { ascending: false });

    if (error) {
      list.innerHTML = "";
      return;
    }
    list.innerHTML = "";
    if (!data || !data.length) {
      list.innerHTML = `<div style="font-size:0.8rem;color:var(--text-muted)">No notes yet — be the first to leave a tip or piece-count note!</div>`;
      return;
    }
    const myEmail = userEmailLower();
    data.forEach((c) => {
      const canDel = (c.author_email || "").toLowerCase() === myEmail || currentProfile?.role === "admin";
      const div = document.createElement("div");
      div.className = "comment-item";
      div.innerHTML = `
        <div class="comment-head">
          <span><strong>${escapeHtml(c.author_name)}</strong> · ${formatTimeAgo(c.created_at)}</span>
          ${canDel ? `<button type="button" class="btn-link" data-del="${c.id}">Delete</button>` : ""}
        </div>
        <div>${escapeHtml(c.content)}</div>
      `;
      const delBtn = div.querySelector("[data-del]");
      if (delBtn) {
        delBtn.addEventListener("click", async () => {
          await sb.from("puzzle_comments").delete().eq("id", c.id);
          loadComments(puzzleId);
        });
      }
      list.appendChild(div);
    });
  }

  /* ---------------- Borrow Workflow Actions ---------------- */
  async function approveBorrowRequest(req) {
    const today = new Date().toISOString().slice(0, 10);
    const { error: e1 } = await sb
      .from("borrow_requests")
      .update({ status: "approved", date_borrowed: today })
      .eq("id", req.id);
    if (e1) return showToast(e1.message);

    const { error: e2 } = await sb
      .from("puzzles")
      .update({
        status: "checked_out",
        borrower_email: req.requester_email,
        borrower_name: req.requester_name,
        date_borrowed: today
      })
      .eq("id", req.puzzle_id);
    if (e2) return showToast(e2.message);

    showToast(`Checked out "${req.puzzle_name}" to ${req.requester_name}!`);
    await loadAllData();
    renderNotificationsModal();
  }

  async function declineBorrowRequest(req) {
    await sb.from("borrow_requests").update({ status: "declined" }).eq("id", req.id);
    await sb.from("puzzles").update({ status: "available" }).eq("id", req.puzzle_id);
    showToast(`Declined request for "${req.puzzle_name}"`);
    await loadAllData();
    renderNotificationsModal();
  }

  async function cancelMyBorrowRequest(req) {
    await sb.from("borrow_requests").delete().eq("id", req.id);
    await sb.from("puzzles").update({ status: "available" }).eq("id", req.puzzle_id);
    showToast("Borrow request canceled");
    await loadAllData();
    renderNotificationsModal();
  }

  async function markPuzzleReturned(puzzle) {
    await sb
      .from("puzzles")
      .update({ status: "available", borrower_email: null, borrower_name: null, date_borrowed: null })
      .eq("id", puzzle.id);
    await sb
      .from("borrow_requests")
      .update({ status: "returned" })
      .eq("puzzle_id", puzzle.id)
      .eq("status", "approved");
    showToast(`"${puzzle.name}" is back and Available!`);
    await loadAllData();
    renderNotificationsModal();
  }

  /* ---------------- Notifications Modal ---------------- */
  function renderNotificationsModal() {
    const myEmail = userEmailLower();
    const incoming = borrowRequests.filter((r) => (r.owner_email || "").toLowerCase() === myEmail);
    const outgoing = borrowRequests.filter((r) => (r.requester_email || "").toLowerCase() === myEmail);

    const inEl = document.getElementById("incomingRequestsList");
    const outEl = document.getElementById("outgoingRequestsList");

    inEl.innerHTML = incoming.length
      ? ""
      : `<div style="font-size:0.82rem;color:var(--text-muted)">No incoming borrow requests yet.</div>`;

    incoming.forEach((r) => {
      const card = document.createElement("div");
      card.className = "req-card";
      card.innerHTML = `
        <div class="req-top">
          <strong>${escapeHtml(r.puzzle_name)}</strong>
          <span class="status-pill status-${r.status === "pending" ? "requested" : r.status === "approved" ? "checked_out" : "available"}">${escapeHtml(r.status)}</span>
        </div>
        <div>Requested by <strong>${escapeHtml(r.requester_name)}</strong> (${escapeHtml(r.requester_email)})</div>
        ${r.requester_phone || r.requester_address ? `<div style="color:var(--text-muted)">${[r.requester_phone, r.requester_address].filter(Boolean).map(escapeHtml).join(" · ")}</div>` : ""}
        ${r.message ? `<div style="font-style:italic">"${escapeHtml(r.message)}"</div>` : ""}
        <div class="req-actions"></div>
      `;
      const act = card.querySelector(".req-actions");
      if (r.status === "pending") {
        const aBtn = document.createElement("button");
        aBtn.type = "button";
        aBtn.className = "btn-primary btn-sm";
        aBtn.textContent = "Approve & Check Out";
        aBtn.addEventListener("click", () => approveBorrowRequest(r));
        const dBtn = document.createElement("button");
        dBtn.type = "button";
        dBtn.className = "btn-outline btn-sm";
        dBtn.textContent = "Decline";
        dBtn.addEventListener("click", () => declineBorrowRequest(r));
        act.append(aBtn, dBtn);
      } else if (r.status === "approved") {
        const p = puzzles.find((x) => x.id === r.puzzle_id);
        if (p && p.status === "checked_out") {
          const rBtn = document.createElement("button");
          rBtn.type = "button";
          rBtn.className = "btn-outline btn-sm";
          rBtn.textContent = "Mark Returned";
          rBtn.addEventListener("click", () => markPuzzleReturned(p));
          act.appendChild(rBtn);
        }
      }
      inEl.appendChild(card);
    });

    outEl.innerHTML = outgoing.length
      ? ""
      : `<div style="font-size:0.82rem;color:var(--text-muted)">You haven't requested any puzzles yet.</div>`;

    outgoing.forEach((r) => {
      const card = document.createElement("div");
      card.className = "req-card";
      card.innerHTML = `
        <div class="req-top">
          <strong>${escapeHtml(r.puzzle_name)}</strong>
          <span class="status-pill status-${r.status === "pending" ? "requested" : r.status === "approved" ? "checked_out" : "available"}">${escapeHtml(r.status)}</span>
        </div>
        <div style="color:var(--text-muted)">Owner: ${escapeHtml(r.owner_email)} · ${formatTimeAgo(r.created_at)}</div>
        <div class="req-actions"></div>
      `;
      const act = card.querySelector(".req-actions");
      if (r.status === "pending") {
        const cBtn = document.createElement("button");
        cBtn.type = "button";
        cBtn.className = "btn-outline btn-sm";
        cBtn.textContent = "Cancel Request";
        cBtn.addEventListener("click", () => cancelMyBorrowRequest(r));
        act.appendChild(cBtn);
      } else if (r.status === "approved") {
        const p = puzzles.find((x) => x.id === r.puzzle_id);
        if (p && p.status === "checked_out") {
          const rBtn = document.createElement("button");
          rBtn.type = "button";
          rBtn.className = "btn-outline btn-sm";
          rBtn.textContent = "Mark Returned";
          rBtn.addEventListener("click", () => markPuzzleReturned(p));
          act.appendChild(rBtn);
        }
      }
      outEl.appendChild(card);
    });
  }

  /* ---------------- Add / Edit Puzzle Form ---------------- */
  function renderFormPhotoThumbs() {
    const wrap = document.getElementById("formPhotoThumbs");
    const ocrRow = document.getElementById("ocrActionRow");
    wrap.innerHTML = "";
    wrap.classList.toggle("hidden", ui.formPhotos.length === 0);
    ocrRow.classList.toggle("hidden", ui.formPhotos.length === 0);

    ui.formPhotos.forEach((item, idx) => {
      const box = document.createElement("div");
      box.className = "form-thumb-box" + (idx === 0 ? " is-main" : "");
      box.title = "Click to set as main cover photo";
      box.innerHTML = `
        <img src="${escapeHtml(item.url)}" alt="Puzzle box ${idx + 1}" />
        ${idx === 0 ? `<span class="thumb-main-tag">Main</span>` : ""}
        <button type="button" class="thumb-remove-btn" aria-label="Remove photo">×</button>
      `;
      box.addEventListener("click", () => {
        if (idx === 0) return;
        const [picked] = ui.formPhotos.splice(idx, 1);
        ui.formPhotos.unshift(picked);
        renderFormPhotoThumbs();
      });
      box.querySelector(".thumb-remove-btn").addEventListener("click", (e) => {
        e.stopPropagation();
        ui.formPhotos.splice(idx, 1);
        renderFormPhotoThumbs();
      });
      wrap.appendChild(box);
    });
  }

  function openPuzzleForm(puzzle = null) {
    document.getElementById("puzzleFormTitle").textContent = puzzle ? "Edit Puzzle" : "Add Puzzle";
    document.getElementById("pFieldId").value = puzzle?.id || "";
    document.getElementById("pFieldName").value = puzzle?.name || "";
    document.getElementById("pFieldBrand").value = puzzle?.brand || "";
    document.getElementById("pFieldArtist").value = puzzle?.artist || "";
    document.getElementById("pFieldPieces").value = puzzle?.piece_count || "";
    document.getElementById("pFieldSize").value = puzzle?.completed_size || "";
    document.getElementById("pFieldOwnerName").value = puzzle?.owner_name || userDisplayName();
    document.getElementById("pFieldStatus").value = puzzle?.status || "available";
    document.getElementById("pFieldNotes").value = puzzle?.notes || "";
    document.getElementById("ocrStatusText").textContent = "";
    document.getElementById("ocrRawDetails").classList.add("hidden");
    document.getElementById("ocrProgressWrap").classList.add("hidden");

    const existingPhotos = Array.isArray(puzzle?.photo_urls) && puzzle.photo_urls.length
      ? puzzle.photo_urls
      : puzzle?.photo_url
        ? [puzzle.photo_url]
        : [];
    ui.formPhotos = existingPhotos.map((url) => ({ url }));
    renderFormPhotoThumbs();
    document.getElementById("formBackdrop").classList.remove("hidden");
  }

  async function handlePhotoFilesSelected(fileList) {
    const files = Array.from(fileList || []).filter((f) => f.type.startsWith("image/")).slice(0, 4 - ui.formPhotos.length);
    if (!files.length) return;
    const statusEl = document.getElementById("ocrStatusText");
    document.getElementById("ocrActionRow").classList.remove("hidden");
    statusEl.textContent = `Uploading ${files.length} photo${files.length === 1 ? "" : "s"}…`;

    const isNew = !document.getElementById("pFieldId").value;
    try {
      for (const file of files) {
        const url = await uploadPhotoToSupabase(file);
        ui.formPhotos.push({ url, file });
      }
      renderFormPhotoThumbs();
      statusEl.textContent = "Uploaded! Running automatic box OCR…";
      if (isNew) {
        await runBoxOcr(true);
      } else {
        statusEl.textContent = "Photos uploaded! Click Scan Box Photos to auto-fill empty fields.";
      }
    } catch (err) {
      statusEl.textContent = `Upload failed: ${err.message}`;
      showToast(`Photo upload failed: ${err.message}`);
    }
  }

  /* ---------------- CSV / JSON Import & Export ---------------- */
  function csvCell(v) {
    const s = String(v ?? "");
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function exportPuzzlesCsv() {
    const headers = ["name", "brand", "artist", "piece_count", "completed_size", "owner_name", "owner_email", "status", "borrower_name", "date_borrowed", "photo_url", "notes"];
    const lines = [headers.join(",")];
    puzzles.forEach((p) => {
      lines.push(headers.map((k) => csvCell(p[k] ?? "")).join(","));
    });
    const blob = new Blob([lines.join("\r\n") + "\r\n"], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `puzzleswap-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${puzzles.length} puzzle(s) to CSV`);
  }

  function parseCsv(text) {
    const rows = [];
    let row = [], cell = "", inQ = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQ) {
        if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') inQ = false;
        else cell += ch;
      } else {
        if (ch === '"') inQ = true;
        else if (ch === ",") { row.push(cell); cell = ""; }
        else if (ch === "\n") { row.push(cell.replace(/\r$/, "")); rows.push(row); row = []; cell = ""; }
        else cell += ch;
      }
    }
    if (cell.length || row.length) { row.push(cell.replace(/\r$/, "")); rows.push(row); }
    return rows.filter((r) => r.some((c) => c.trim() !== ""));
  }

  function importPuzzlesFile(file) {
    if (!currentUser) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const text = String(reader.result || "");
      let rowsToInsert = [];

      const mapObj = (o) => ({
        name: String(o.name || o.title || "").trim(),
        brand: String(o.brand || "").trim(),
        artist: String(o.artist || "").trim(),
        photo_url: String(o.photo_url || o.image_url || o.photo || "").trim(),
        photo_urls: o.photo_url ? [String(o.photo_url).trim()] : [],
        piece_count: o.piece_count || o.pieces ? Number(String(o.piece_count || o.pieces).replace(/[^0-9]/g, "")) || null : null,
        completed_size: String(o.completed_size || o.size || "").trim(),
        owner_id: currentUser.id,
        owner_email: currentUser.email.toLowerCase(),
        owner_name: String(o.owner_name || o.owner || userDisplayName()).trim(),
        notes: String(o.notes || "").trim(),
        status: ["available", "requested", "checked_out"].includes(String(o.status || "").toLowerCase())
          ? String(o.status).toLowerCase()
          : "available"
      });

      if (file.name.toLowerCase().endsWith(".json") || text.trim().startsWith("[") || text.trim().startsWith("{")) {
        try {
          const parsed = JSON.parse(text);
          const arr = Array.isArray(parsed) ? parsed : (parsed.puzzles || parsed.items || []);
          rowsToInsert = arr.map(mapObj).filter((x) => x.name);
        } catch {
          return showToast("Invalid JSON file.");
        }
      } else {
        const csvRows = parseCsv(text);
        if (csvRows.length < 2) return showToast("CSV file is empty.");
        const hdr = csvRows[0].map((h) => h.trim().toLowerCase());
        for (let i = 1; i < csvRows.length; i++) {
          const obj = {};
          hdr.forEach((h, j) => { obj[h] = csvRows[i][j] || ""; });
          const mapped = mapObj(obj);
          if (mapped.name) rowsToInsert.push(mapped);
        }
      }

      if (!rowsToInsert.length) return showToast("No puzzles found in file.");
      const { data, error } = await sb.from("puzzles").insert(rowsToInsert).select();
      if (error) return showToast(`Import failed: ${error.message}`);
      showToast(`Imported ${data.length} puzzle(s)!`);
      await loadAllData();
    };
    reader.readAsText(file);
  }

  /* ---------------- Event Bindings ---------------- */
  function bindEvents() {
    // Auth Tabs & Form
    const tabIn = document.getElementById("authTabIn");
    const tabUp = document.getElementById("authTabUp");
    const nameWrap = document.getElementById("authNameWrap");
    const authBtn = document.getElementById("authSubmitBtn");

    tabIn.addEventListener("click", () => {
      authMode = "signin";
      tabIn.classList.add("active");
      tabUp.classList.remove("active");
      nameWrap.classList.add("hidden");
      authBtn.textContent = "Sign In";
      showAuthMsg("");
    });

    tabUp.addEventListener("click", () => {
      authMode = "signup";
      tabUp.classList.add("active");
      tabIn.classList.remove("active");
      nameWrap.classList.remove("hidden");
      authBtn.textContent = "Create Account";
      showAuthMsg("");
    });

    document.getElementById("authPwToggle").addEventListener("click", () => {
      const el = document.getElementById("authPassword");
      el.type = el.type === "password" ? "text" : "password";
    });

    document.getElementById("recoveryPwToggle").addEventListener("click", () => {
      const el = document.getElementById("recoveryPassword");
      el.type = el.type === "password" ? "text" : "password";
    });

    document.getElementById("authForgotBtn").addEventListener("click", async () => {
      const email = document.getElementById("authEmail").value.trim();
      if (!email) return showAuthMsg("Enter your email above first.");
      const redirectTo = window.location.origin + window.location.pathname;
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo });
      if (error) showAuthMsg(error.message);
      else showAuthMsg(`Reset link sent to ${email}!`, true);
    });

    document.getElementById("authForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = document.getElementById("authEmail").value.trim();
      const password = document.getElementById("authPassword").value;
      const displayName = document.getElementById("authName").value.trim();
      showAuthMsg("");
      authBtn.disabled = true;
      try {
        if (authMode === "signin") {
          const { error } = await sb.auth.signInWithPassword({ email, password });
          if (error) showAuthMsg(error.message);
        } else {
          const redirectTo = window.location.origin + window.location.pathname;
          const { data, error } = await sb.auth.signUp({
            email,
            password,
            options: {
              emailRedirectTo: redirectTo,
              data: { display_name: displayName || email.split("@")[0] }
            }
          });
          if (error) showAuthMsg(error.message);
          else if (data?.session) showAuthMsg("Account created — welcome!", true);
          else showAuthMsg("Account created! Check your email to confirm, then Sign In.", true);
        }
      } finally {
        authBtn.disabled = false;
      }
    });

    document.getElementById("recoveryForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const pw = document.getElementById("recoveryPassword").value;
      const msg = document.getElementById("recoveryMsg");
      const { error } = await sb.auth.updateUser({ password: pw });
      if (error) {
        msg.textContent = error.message;
        msg.classList.remove("ok", "hidden");
      } else {
        msg.textContent = "Password updated!";
        msg.classList.add("ok");
        msg.classList.remove("hidden");
        setTimeout(() => {
          closeRecoveryForm();
          setSignedInUI(true);
        }, 650);
      }
    });

    document.getElementById("recoveryCancelBtn").addEventListener("click", () => {
      closeRecoveryForm();
      if (currentUser) setSignedInUI(true);
    });

    document.getElementById("signOutBtn").addEventListener("click", async () => {
      await sb.auth.signOut();
      showToast("Signed out");
    });

    // Navbar Profile & Notifications
    document.getElementById("profileBtn").addEventListener("click", () => {
      document.getElementById("profEmail").value = currentUser?.email || "";
      document.getElementById("profDisplayName").value = currentProfile?.display_name || userDisplayName();
      document.getElementById("profAddress").value = currentProfile?.address || "";
      document.getElementById("profPhone").value = currentProfile?.phone || "";
      document.getElementById("profileBackdrop").classList.remove("hidden");
    });
    document.getElementById("closeProfileBtn").addEventListener("click", () => {
      document.getElementById("profileBackdrop").classList.add("hidden");
    });
    document.getElementById("openChangePwBtn").addEventListener("click", () => {
      document.getElementById("profileBackdrop").classList.add("hidden");
      openRecoveryForm();
    });
    document.getElementById("profileForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const updates = {
        display_name: document.getElementById("profDisplayName").value.trim(),
        address: document.getElementById("profAddress").value.trim(),
        phone: document.getElementById("profPhone").value.trim()
      };
      const { error } = await sb.from("profiles").update(updates).eq("id", currentUser.id);
      if (error) return showToast(error.message);
      currentProfile = { ...currentProfile, ...updates };
      document.getElementById("profileBackdrop").classList.add("hidden");
      showToast("Profile updated!");
    });

    document.getElementById("notificationsBtn").addEventListener("click", () => {
      renderNotificationsModal();
      document.getElementById("notifBackdrop").classList.remove("hidden");
    });
    document.getElementById("closeNotifBtn").addEventListener("click", () => {
      document.getElementById("notifBackdrop").classList.add("hidden");
    });

    // Search, Sort, Filters
    document.getElementById("searchInput").addEventListener("input", (e) => {
      ui.search = e.target.value;
      renderLibrary();
    });
    document.getElementById("sortSelect").addEventListener("change", (e) => {
      ui.sort = e.target.value;
      renderLibrary();
    });
    document.querySelectorAll("#filterBar .filter-pill[data-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        ui.filter = btn.dataset.filter;
        renderLibrary();
      });
    });
    document.getElementById("clearArtistFilterBtn").addEventListener("click", () => {
      ui.artistFilter = "";
      renderLibrary();
    });
    document.getElementById("scanArtistsBtn").addEventListener("click", scanMissingArtists);

    // Bulk Edit
    document.getElementById("bulkEditToggleBtn").addEventListener("click", () => {
      ui.bulkMode = !ui.bulkMode;
      if (!ui.bulkMode) ui.selectedIds.clear();
      renderLibrary();
    });
    document.getElementById("bulkSelectAllBtn").addEventListener("click", () => {
      getFilteredPuzzles().forEach((p) => ui.selectedIds.add(p.id));
      renderLibrary();
    });
    document.getElementById("bulkClearBtn").addEventListener("click", () => {
      ui.selectedIds.clear();
      renderLibrary();
    });
    document.getElementById("bulkApplyStatusBtn").addEventListener("click", async () => {
      const st = document.getElementById("bulkStatusSelect").value;
      const ids = Array.from(ui.selectedIds);
      if (!st || !ids.length) return showToast("Select puzzles and a status first.");
      const patch = st === "available"
        ? { status: st, borrower_email: null, borrower_name: null, date_borrowed: null }
        : { status: st };
      const { error } = await sb.from("puzzles").update(patch).in("id", ids);
      if (error) return showToast(error.message);
      ui.selectedIds.clear();
      showToast(`Updated ${ids.length} puzzle(s)`);
      await loadAllData();
    });
    document.getElementById("bulkDeleteBtn").addEventListener("click", async () => {
      const ids = Array.from(ui.selectedIds);
      if (!ids.length) return;
      if (!confirm(`Delete ${ids.length} selected puzzle(s)? (Only puzzles you own can be deleted.)`)) return;
      const { error } = await sb.from("puzzles").delete().in("id", ids);
      if (error) return showToast(error.message);
      ui.selectedIds.clear();
      showToast("Deleted selected puzzles");
      await loadAllData();
    });

    document.getElementById("exportPuzzlesCsvBtn").addEventListener("click", exportPuzzlesCsv);
    const onImportChange = (e) => {
      const f = e.target.files?.[0];
      if (f) importPuzzlesFile(f);
      e.target.value = "";
    };
    document.getElementById("importPuzzlesInput").addEventListener("change", onImportChange);
    document.getElementById("emptyImportInput").addEventListener("change", onImportChange);

    // Add / Edit Puzzle Modal
    document.getElementById("openAddPuzzleBtn").addEventListener("click", () => openPuzzleForm(null));
    document.getElementById("emptyAddBtn").addEventListener("click", () => openPuzzleForm(null));
    document.getElementById("closeFormBtn").addEventListener("click", () => document.getElementById("formBackdrop").classList.add("hidden"));
    document.getElementById("cancelFormBtn").addEventListener("click", () => document.getElementById("formBackdrop").classList.add("hidden"));

    const photoInput = document.getElementById("photoFileInput");
    photoInput.addEventListener("change", (e) => {
      handlePhotoFilesSelected(e.target.files);
      e.target.value = "";
    });

    const dz = document.getElementById("uploadDropzone");
    dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("dragover"); });
    dz.addEventListener("dragleave", () => dz.classList.remove("dragover"));
    dz.addEventListener("drop", (e) => {
      e.preventDefault();
      dz.classList.remove("dragover");
      handlePhotoFilesSelected(e.dataTransfer?.files);
    });

    document.getElementById("runOcrBtn").addEventListener("click", () => runBoxOcr(false));

    document.getElementById("puzzleForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const saveBtn = document.getElementById("savePuzzleBtn");
      saveBtn.disabled = true;
      try {
        const id = document.getElementById("pFieldId").value;
        const photoUrls = ui.formPhotos.map((x) => x.url);
        const payload = {
          name: document.getElementById("pFieldName").value.trim(),
          brand: document.getElementById("pFieldBrand").value.trim(),
          artist: document.getElementById("pFieldArtist").value.trim(),
          piece_count: document.getElementById("pFieldPieces").value ? Number(document.getElementById("pFieldPieces").value) : null,
          completed_size: document.getElementById("pFieldSize").value.trim(),
          owner_name: document.getElementById("pFieldOwnerName").value.trim() || userDisplayName(),
          status: document.getElementById("pFieldStatus").value,
          notes: document.getElementById("pFieldNotes").value.trim(),
          photo_url: photoUrls[0] || "",
          photo_urls: photoUrls
        };

        if (id) {
          const { error } = await sb.from("puzzles").update(payload).eq("id", id);
          if (error) throw error;
          showToast(`Updated "${payload.name}"`);
        } else {
          const { error } = await sb.from("puzzles").insert({
            ...payload,
            owner_id: currentUser.id,
            owner_email: currentUser.email.toLowerCase()
          });
          if (error) throw error;
          showToast(`Added "${payload.name}" to library!`);
        }

        document.getElementById("formBackdrop").classList.add("hidden");
        await loadAllData();
      } catch (err) {
        showToast(`Save failed: ${err.message}`);
      } finally {
        saveBtn.disabled = false;
      }
    });

    // Detail Modal Controls
    document.getElementById("closeDetailBtn").addEventListener("click", () => {
      activeDetailId = null;
      document.getElementById("detailBackdrop").classList.add("hidden");
    });

    document.getElementById("detailEditBtn").addEventListener("click", () => {
      const p = puzzles.find((x) => x.id === activeDetailId);
      if (!p) return;
      document.getElementById("detailBackdrop").classList.add("hidden");
      openPuzzleForm(p);
    });

    document.getElementById("detailDeleteBtn").addEventListener("click", async () => {
      const p = puzzles.find((x) => x.id === activeDetailId);
      if (!p || !confirm(`Delete "${p.name}" from the library?`)) return;
      const { error } = await sb.from("puzzles").delete().eq("id", p.id);
      if (error) return showToast(error.message);
      activeDetailId = null;
      document.getElementById("detailBackdrop").classList.add("hidden");
      showToast(`Deleted "${p.name}"`);
      await loadAllData();
    });

    document.getElementById("detailCompletedBtn").addEventListener("click", async () => {
      const p = puzzles.find((x) => x.id === activeDetailId);
      if (!p) return;
      const myEmail = userEmailLower();
      const cur = Array.isArray(p.completed_by) ? [...p.completed_by] : [];
      const exists = cur.some((e) => e.toLowerCase() === myEmail);
      const next = exists ? cur.filter((e) => e.toLowerCase() !== myEmail) : [...cur, myEmail];
      const { error } = await sb.from("puzzles").update({ completed_by: next }).eq("id", p.id);
      if (error) return showToast(error.message);
      p.completed_by = next;
      renderDetailModal(p);
      renderLibrary();
      showToast(exists ? "Removed from your completed list" : "Marked as completed!");
    });

    document.querySelectorAll("#detailStarPicker .star-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const p = puzzles.find((x) => x.id === activeDetailId);
        if (!p) return;
        const stars = Number(btn.dataset.star);
        const myEmail = userEmailLower();
        const nextRatings = { ...(p.difficulty_ratings || {}), [myEmail]: stars };
        const { error } = await sb.from("puzzles").update({ difficulty_ratings: nextRatings }).eq("id", p.id);
        if (error) return showToast(error.message);
        p.difficulty_ratings = nextRatings;
        renderDetailModal(p);
        renderLibrary();
        showToast(`Rated ${stars} ★`);
      });
    });

    document.getElementById("cancelBorrowFormBtn").addEventListener("click", () => {
      document.getElementById("borrowRequestForm").classList.add("hidden");
    });

    document.getElementById("borrowRequestForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const p = puzzles.find((x) => x.id === activeDetailId);
      if (!p) return;
      const msg = document.getElementById("borrowMessageInput").value.trim();

      const { error: e1 } = await sb.from("borrow_requests").insert({
        puzzle_id: p.id,
        puzzle_name: p.name,
        requester_id: currentUser.id,
        requester_email: userEmailLower(),
        requester_name: userDisplayName(),
        requester_address: currentProfile?.address || "",
        requester_phone: currentProfile?.phone || "",
        owner_email: (p.owner_email || "").toLowerCase(),
        status: "pending",
        message: msg
      });
      if (e1) return showToast(`Request failed: ${e1.message}`);

      await sb.from("puzzles").update({ status: "requested" }).eq("id", p.id);
      document.getElementById("borrowRequestForm").classList.add("hidden");
      showToast(`Borrow request sent to ${p.owner_name}!`);
      await loadAllData();
    });

    document.getElementById("commentForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const p = puzzles.find((x) => x.id === activeDetailId);
      const input = document.getElementById("commentInput");
      const content = input.value.trim();
      if (!p || !content) return;
      const { error } = await sb.from("puzzle_comments").insert({
        puzzle_id: p.id,
        author_id: currentUser.id,
        author_email: userEmailLower(),
        author_name: userDisplayName(),
        content
      });
      if (error) return showToast(error.message);
      input.value = "";
      await loadComments(p.id);
    });

    // Backdrop clicks to close modals
    ["detailBackdrop", "formBackdrop", "notifBackdrop", "profileBackdrop"].forEach((id) => {
      document.getElementById(id).addEventListener("click", (e) => {
        if (e.target.id === id) {
          document.getElementById(id).classList.add("hidden");
          if (id === "detailBackdrop") activeDetailId = null;
        }
      });
    });
  }

  bindEvents();
  initAuth();
})();
