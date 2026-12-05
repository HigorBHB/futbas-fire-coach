/* ===========================
   🎙️ MAGNUS BETA — voz local (Whisper no backend)
   Texto só na tela; cada nova gravação substitui o anterior.
   =========================== */

(function () {
    function magnusBetaBackendBase() {
        var b =
            typeof getBackendUrl === "function"
                ? getBackendUrl()
                : typeof window !== "undefined" && window.BACKEND_URL
                  ? window.BACKEND_URL
                  : "";
        return String(b || "").replace(/\/$/, "");
    }

    function pickMediaRecorderMime() {
        var types = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
        for (var i = 0; i < types.length; i++) {
            if (window.MediaRecorder && MediaRecorder.isTypeSupported(types[i])) {
                return types[i];
            }
        }
        return "";
    }

    function extensionForMime(mime) {
        if (!mime) return "webm";
        if (mime.indexOf("mp4") !== -1) return "m4a";
        return "webm";
    }

    window.goMagnusBetaBack = function () {
        if (window.__magnusBetaMicCleanup) {
            try {
                window.__magnusBetaMicCleanup();
            } catch (e) {}
            window.__magnusBetaMicCleanup = null;
        }
        if (window.__magnusBetaPttUpHandler) {
            try {
                window.removeEventListener("pointerup", window.__magnusBetaPttUpHandler);
                window.removeEventListener("pointercancel", window.__magnusBetaPttUpHandler);
            } catch (e2) {}
            window.__magnusBetaPttUpHandler = null;
        }
        if (typeof goHome === "function") goHome();
    };

    window.goMagnusBeta = function () {
        if (window.dateTimeInterval) clearInterval(window.dateTimeInterval);
        state.currentScreen = "magnusBeta";
        state.currentMode = null;
        setHeaderModeLabel("Beta");

        renderScreen(`
            <div class="center-flex-col magnus-beta-wrap" style="max-width:520px;width:100%;padding:0 1rem;box-sizing:border-box;">
                <button type="button" class="back-btn" onclick="goMagnusBetaBack()" style="align-self:flex-start;margin-bottom:0.75rem;">
                    <i data-feather="arrow-left"></i><span>Voltar</span>
                </button>
                <h2 class="magnus-beta-title" style="margin:0 0 0.5rem;font-size:1.35rem;font-weight:600;color:var(--text-main);text-align:center;">
                    Beta — voz para texto
                </h2>
                <p class="magnus-beta-hint" style="margin:0 0 1rem;font-size:0.88rem;opacity:0.85;text-align:center;line-height:1.35;">
                    Segure o botão para falar. O texto aparece abaixo e fica só neste aparelho.
                    Requer o backend com Whisper (<code style="font-size:0.85em;">MAGNUS_BETA_WHISPER=1</code>).
                </p>
                <p id="magnusBetaStatus" class="magnus-beta-status" style="min-height:1.25rem;font-size:0.82rem;text-align:center;margin-bottom:0.5rem;"></p>
                <button type="button" id="magnusBetaPtt" class="home-btn home-btn-primary magnus-beta-ptt"
                    style="width:100%;max-width:360px;min-height:4.5rem;font-size:1.1rem;touch-action:none;user-select:none;">
                    <i data-feather="mic"></i>
                    <div>Segure para falar</div>
                </button>
                <label for="magnusBetaText" style="align-self:stretch;margin-top:1.25rem;font-size:0.9rem;opacity:0.9;">Transcrição</label>
                <textarea id="magnusBetaText" readonly rows="8" placeholder="A transcrição aparece aqui…"
                    style="width:100%;box-sizing:border-box;margin-top:0.35rem;padding:0.75rem;border-radius:var(--radius-md);border:2px solid rgba(255,255,255,0.2);background:rgba(0,0,0,0.35);color:var(--text-main);font-size:1rem;line-height:1.45;resize:vertical;"></textarea>
            </div>
        `);

        try {
            if (window.feather && feather.replace) feather.replace();
        } catch (e) {}

        var statusEl = document.getElementById("magnusBetaStatus");
        var ta = document.getElementById("magnusBetaText");
        var ptt = document.getElementById("magnusBetaPtt");

        function setStatus(msg, isErr) {
            if (!statusEl) return;
            statusEl.textContent = msg || "";
            statusEl.style.color = isErr ? "#ffb4b4" : "inherit";
        }

        var base = magnusBetaBackendBase();
        if (!base) {
            setStatus("Defina BACKEND_URL para o servidor Flask (ex.: http://127.0.0.1:5000).", true);
        } else {
            fetch(base + "/api/magnus-beta/status")
                .then(function (r) {
                    return r.json();
                })
                .then(function (j) {
                    if (j && j.whisperRouteEnabled && j.whisperInstalled) {
                        setStatus("Servidor pronto para transcrever.", false);
                    } else if (j && j.whisperRouteEnabled && !j.whisperInstalled) {
                        setStatus("Servidor sem openai-whisper instalado.", true);
                    } else {
                        setStatus(
                            "No servidor: MAGNUS_BETA_WHISPER=1 e pip install openai-whisper (+ ffmpeg).",
                            true
                        );
                    }
                })
                .catch(function () {
                    setStatus("Não foi possível contactar o backend em " + base + ".", true);
                });
        }

        var mediaStream = null;
        var recorder = null;
        var chunks = [];
        var chosenMime = pickMediaRecorderMime();
        var isRecording = false;

        function stopMic() {
            if (mediaStream) {
                mediaStream.getTracks().forEach(function (t) {
                    try {
                        t.stop();
                    } catch (e) {}
                });
            }
            mediaStream = null;
        }

        window.__magnusBetaMicCleanup = function () {
            stopMic();
            recorder = null;
            chunks = [];
        };

        function ensureMic() {
            if (mediaStream) return Promise.resolve(mediaStream);
            if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
                return Promise.reject(new Error("Microfone não disponível neste navegador."));
            }
            return navigator.mediaDevices
                .getUserMedia({ audio: true })
                .then(function (s) {
                    mediaStream = s;
                    return s;
                });
        }

        function uploadBlob(blob) {
            if (!base) {
                setStatus("Sem BACKEND_URL.", true);
                return;
            }
            var ext = extensionForMime(chosenMime);
            var fd = new FormData();
            fd.append("audio", blob, "gravacao." + ext);
            setStatus("A transcrever…", false);
            if (ptt) ptt.disabled = true;
            fetch(base + "/api/magnus-beta/transcribe", { method: "POST", body: fd })
                .then(function (r) {
                    return r.text().then(function (text) {
                        var j = null;
                        try {
                            j = text ? JSON.parse(text) : null;
                        } catch (e) {
                            j = null;
                        }
                        return { ok: r.ok, j: j, raw: text };
                    });
                })
                .then(function (_ref) {
                    var ok = _ref.ok;
                    var j = _ref.j;
                    if (ok && j && j.success) {
                        if (ta) ta.value = j.text != null ? String(j.text) : "";
                        setStatus("Pronto.", false);
                    } else {
                        var err =
                            (j && j.error) ||
                            (!j && _ref.raw ? _ref.raw.slice(0, 200) : "") ||
                            "Falha na transcrição.";
                        setStatus(err, true);
                    }
                })
                .catch(function (err) {
                    setStatus(err && err.message ? err.message : "Erro de rede.", true);
                })
                .finally(function () {
                    if (ptt) ptt.disabled = false;
                });
        }

        function onPttUp() {
            if (window.__magnusBetaPttUpHandler) {
                window.removeEventListener("pointerup", window.__magnusBetaPttUpHandler);
                window.removeEventListener("pointercancel", window.__magnusBetaPttUpHandler);
                window.__magnusBetaPttUpHandler = null;
            }
            if (!isRecording) return;
            isRecording = false;
            if (ptt) {
                ptt.classList.remove("magnus-beta-ptt--active");
                ptt.style.opacity = "";
            }
            if (recorder && recorder.state !== "inactive") {
                try {
                    recorder.stop();
                } catch (e) {
                    setStatus("Erro ao parar a gravação.", true);
                }
            } else {
                setStatus("", false);
            }
        }

        function onPttDown(ev) {
            if (ev && ev.button !== 0 && ev.pointerType === "mouse") return;
            ev.preventDefault();
            if (!base) return;
            if (ptt && ptt.disabled) return;
            ensureMic()
                .then(function (stream) {
                    chunks = [];
                    var opts = chosenMime ? { mimeType: chosenMime } : undefined;
                    try {
                        recorder = opts ? new MediaRecorder(stream, opts) : new MediaRecorder(stream);
                    } catch (e) {
                        recorder = new MediaRecorder(stream);
                    }
                    recorder.ondataavailable = function (e) {
                        if (e.data && e.data.size > 0) chunks.push(e.data);
                    };
                    recorder.onstop = function () {
                        var blob = new Blob(chunks, { type: recorder.mimeType || chosenMime || "audio/webm" });
                        chunks = [];
                        recorder = null;
                        if (!blob || blob.size < 200) {
                            setStatus("Gravação muito curta.", true);
                            return;
                        }
                        uploadBlob(blob);
                    };
                    recorder.start();
                    isRecording = true;
                    if (ptt) {
                        ptt.classList.add("magnus-beta-ptt--active");
                        ptt.style.opacity = "0.92";
                    }
                    window.__magnusBetaPttUpHandler = onPttUp;
                    window.addEventListener("pointerup", window.__magnusBetaPttUpHandler);
                    window.addEventListener("pointercancel", window.__magnusBetaPttUpHandler);
                })
                .catch(function (err) {
                    setStatus(err && err.message ? err.message : "Microfone recusado ou indisponível.", true);
                });
        }

        if (ptt) {
            ptt.addEventListener("pointerdown", onPttDown);
        }

        updateSettingsButtonVisibility();
    };
})();
