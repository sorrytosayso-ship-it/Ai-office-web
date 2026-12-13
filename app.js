/* AI 비서실 대시보드 — 정적 웹(GitHub Pages)
 * 비밀값은 여기에 없습니다. GOOGLE_CLIENT_ID 와 RELAY_BASE_URL 만 config.js 에서 읽습니다.
 */
(function () {
  "use strict";

  var CFG = window.AI_OFFICE_CONFIG || {};
  var SESSION_KEY = "ai_office_session";
  var EMAIL_KEY = "ai_office_email";
  var TURNS_KEY = "ai_office_meeting_turns";
  var MODE_KEY = "ai_office_room_mode";
  var TARGET_KEY = "ai_office_room_target";
  var OFFICE_POLL_MS = 25000;
  var ROOM_POLL_MS = 28000;

  var state = {
    tab: "office",
    office: [],
    room: [],
    officeTarget: "muse",
    roomTarget: "muse",
    roomMode: "single",
    meetingTurns: 4,
    collapsed: false,
    acked: new Set(),
    timers: { office: null, room: null },
    sendingOffice: false,
    sendingRoom: false,
    googleReady: false,
  };

  // ── DOM 숏컷 ────────────────────────────────────────────────
  function $(id) {
    return document.getElementById(id);
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function showScreen(name) {
    ["loading", "config", "login", "app"].forEach(function (key) {
      var node = $("screen-" + key);
      if (node) node.classList.toggle("hidden", key !== name);
    });
  }

  // ── 설정 확인 ───────────────────────────────────────────────
  function relayConfigured() {
    var url = String(CFG.RELAY_BASE_URL || "").trim();
    return !!url && !/YOUR-RELAY/i.test(url);
  }

  function googleConfigured() {
    var id = String(CFG.GOOGLE_CLIENT_ID || "").trim();
    return !!id && !/^YOUR/i.test(id);
  }

  function baseUrl() {
    return String(CFG.RELAY_BASE_URL || "").trim().replace(/\/+$/, "");
  }

  // ── 세션 ────────────────────────────────────────────────────
  function token() {
    return sessionStorage.getItem(SESSION_KEY) || "";
  }

  function saveSession(data) {
    sessionStorage.setItem(SESSION_KEY, data.token);
    sessionStorage.setItem(EMAIL_KEY, data.email || "");
    $("sessionEmail").textContent = data.email || "로그인됨";
  }

  function clearSession() {
    sessionStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(EMAIL_KEY);
  }

  function UnauthorizedError(message) {
    this.name = "UnauthorizedError";
    this.message = message || "세션이 만료되었습니다.";
  }
  UnauthorizedError.prototype = Object.create(Error.prototype);

  // ── API ─────────────────────────────────────────────────────
  function api(path, options) {
    options = options || {};
    var headers = { Accept: "application/json" };
    if (options.body !== undefined) headers["Content-Type"] = "application/json";
    var tokenValue = token();
    if (tokenValue && options.auth !== false) headers.Authorization = "Bearer " + tokenValue;

    return fetch(baseUrl() + path, {
      method: options.method || "GET",
      headers: headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    }).then(function (res) {
      if (res.status === 401) {
        return res.text().then(function () {
          throw new UnauthorizedError("세션이 만료되었습니다. 다시 로그인해 주세요.");
        });
      }
      return res
        .json()
        .catch(function () {
          return {};
        })
        .then(function (data) {
          if (!res.ok) {
            var detail = data && data.detail ? data.detail : "HTTP " + res.status;
            if (typeof detail !== "string") detail = JSON.stringify(detail);
            var error = new Error(detail);
            error.status = res.status;
            error.retryAfter = res.headers.get("Retry-After");
            throw error;
          }
          return data;
        });
    });
  }

  function onUnauthorized() {
    stopTimers();
    clearSession();
    showScreen("login");
    initLogin();
    showLoginError("세션이 만료됐어요. 다시 로그인해 주세요.");
  }

  function handleError(error, where) {
    if (error instanceof UnauthorizedError) {
      onUnauthorized();
      return;
    }
    if (error && error.status === 429) {
      var wait = error.retryAfter ? error.retryAfter + "초" : "잠시";
      toast("요청이 너무 많아요 · " + wait + " 뒤에 다시 시도해요");
      return;
    }
    if (where === "office") {
      $("officeStatus").textContent = "연결이 지연되고 있어요";
    } else if (where === "room") {
      $("roomStatus").textContent = "연결이 지연되고 있어요 · 곧 다시 시도할게요";
    }
    console.warn("[ai-office] " + where + " 실패:", error && error.message);
  }

  // ── 토스트 ──────────────────────────────────────────────────
  var toastTimer = null;
  function toast(message) {
    var node = $("toast");
    node.textContent = message;
    node.classList.remove("hidden");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      node.classList.add("hidden");
    }, 3200);
  }

  // ── 로그인 ──────────────────────────────────────────────────
  function showLoginError(message) {
    var node = $("loginError");
    node.textContent = message || "";
    node.classList.toggle("hidden", !message);
  }

  function initLogin() {
    showLoginError("");
    var slot = $("googleButton");
    slot.innerHTML = "";
    $("devLogin").classList.toggle("hidden", !CFG.ALLOW_DEV_LOGIN);

    if (!googleConfigured()) {
      slot.appendChild(
        el("p", "muted small", "config.js 의 GOOGLE_CLIENT_ID 를 채우면 Google 로그인 버튼이 나타나요.")
      );
      return;
    }
    if (state.googleReady && window.google && window.google.accounts) {
      renderGoogleButton();
      return;
    }
    if (window.google && window.google.accounts) {
      state.googleReady = true;
      renderGoogleButton();
      return;
    }
    var script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = function () {
      state.googleReady = true;
      renderGoogleButton();
    };
    script.onerror = function () {
      slot.appendChild(el("p", "error", "Google 로그인 스크립트를 불러오지 못했어요."));
    };
    document.head.appendChild(script);
  }

  function renderGoogleButton() {
    var slot = $("googleButton");
    slot.innerHTML = "";
    google.accounts.id.initialize({
      client_id: CFG.GOOGLE_CLIENT_ID,
      callback: onGoogleCredential,
      auto_select: false,
      cancel_on_tap_outside: true,
    });
    google.accounts.id.renderButton(slot, {
      type: "standard",
      theme: "filled_black",
      size: "large",
      shape: "pill",
      text: "signin_with",
      locale: "ko",
    });
  }

  function onGoogleCredential(response) {
    if (!response || !response.credential) return;
    showLoginError("");
    api("/api/auth/google", { method: "POST", body: { id_token: response.credential }, auth: false })
      .then(function (data) {
        saveSession(data);
        enterApp();
      })
      .catch(function (error) {
        showLoginError("로그인에 실패했어요: " + error.message);
      });
  }

  function onDevLogin() {
    var email = $("devEmail").value.trim();
    if (!email) {
      showLoginError("이메일을 입력해 주세요.");
      return;
    }
    api("/api/auth/google", { method: "POST", body: { id_token: "dev:" + email }, auth: false })
      .then(function (data) {
        saveSession(data);
        enterApp();
      })
      .catch(function (error) {
        showLoginError("개발용 로그인 실패: " + error.message);
      });
  }

  function logout() {
    if (window.google && google.accounts && google.accounts.id) {
      try {
        google.accounts.id.disableAutoSelect();
      } catch (e) {
        /* noop */
      }
    }
    stopTimers();
    clearSession();
    state.office = [];
    state.room = [];
    state.acked.clear();
    showScreen("login");
    initLogin();
  }

  // ── 타이머 ─────────────────────────────────────────────────
  function startTimers() {
    stopTimers();
    state.timers.office = setInterval(function () {
      pollOffice();
    }, OFFICE_POLL_MS);
    state.timers.room = setInterval(function () {
      syncRoom();
    }, ROOM_POLL_MS);
  }

  function stopTimers() {
    if (state.timers.office) clearInterval(state.timers.office);
    if (state.timers.room) clearInterval(state.timers.room);
    state.timers.office = null;
    state.timers.room = null;
  }

  // ── 앱 진입 ────────────────────────────────────────────────
  function enterApp() {
    showScreen("app");
    $("sessionEmail").textContent = sessionStorage.getItem(EMAIL_KEY) || "로그인됨";
    applyStoredComposer();
    renderOffice();
    renderRoom();
    startTimers();
    api("/api/auth/me")
      .then(function (data) {
        if (data && data.email) {
          sessionStorage.setItem(EMAIL_KEY, data.email);
          $("sessionEmail").textContent = data.email;
        }
      })
      .catch(function () {
        /* 폴링에서 401 이면 로그아웃 처리된다 */
      });
    pollOffice();
    syncRoom(true);
  }

  // ── 탭 ─────────────────────────────────────────────────────
  function switchTab(tab) {
    state.tab = tab;
    Array.prototype.forEach.call(document.querySelectorAll(".tab"), function (button) {
      var active = button.getAttribute("data-tab") === tab;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", active ? "true" : "false");
    });
    $("tab-office").classList.toggle("hidden", tab !== "office");
    $("tab-room").classList.toggle("hidden", tab !== "room");
    if (tab === "office") pollOffice();
    if (tab === "room") syncRoom(true);
  }

  // ── 탭1: 비서실 지시 ────────────────────────────────────────
  function officeTargetName(target) {
    return target === "pickle" ? "피클 AI" : "메타 뮤즈";
  }

  function targetOfSource(source) {
    return source === "pickle" ? "pickle" : "muse";
  }

  function formatTime(iso) {
    if (!iso) return "";
    var date = new Date(iso);
    if (isNaN(date.getTime())) return "";
    try {
      return date.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });
    } catch (e) {
      return "";
    }
  }

  function pollOffice() {
    return api("/api/agent-chat/feed?channel=office&limit=100")
      .then(function (data) {
        state.office = data.items || [];
        renderOffice();
        var fresh = state.office
          .filter(function (item) {
            return item.status === "done" && !item.acked && !state.acked.has(item.id);
          })
          .map(function (item) {
            return item.id;
          });
        if (!fresh.length) return null;
        fresh.forEach(function (id) {
          state.acked.add(id);
        });
        return api("/api/muse-chat/ack", { method: "POST", body: { ids: fresh } })
          .then(function () {
            state.office.forEach(function (item) {
              if (fresh.indexOf(item.id) !== -1) item.acked = true;
            });
            renderOffice();
            toast(fresh.length + "건 화면에 띄워 확인 처리했어요");
          })
          .catch(function (error) {
            fresh.forEach(function (id) {
              state.acked.delete(id);
            });
            throw error;
          });
      })
      .catch(function (error) {
        handleError(error, "office");
      });
  }

  function renderOffice() {
    var list = $("officeList");
    var status = $("officeStatus");
    list.innerHTML = "";

    var items = state.office.slice().reverse();
    var pending = items.filter(function (item) {
      return item.status === "pending";
    }).length;
    var done = items.filter(function (item) {
      return item.status === "done";
    }).length;

    if (!items.length) {
      list.appendChild(el("div", "empty", "아직 보낸 지시가 없어요. 위에서 첫 지시를 보내 보세요."));
      status.textContent = "아직 없음";
      return;
    }
    status.textContent = "답변 " + done + "건 · 대기 " + pending + "건";

    items.forEach(function (item) {
      var card = el("article", "office-card");
      var top = el("div", "office-top");
      var target = el("span", "office-target");
      target.appendChild(
        el("span", null, targetOfSource(item.source) === "pickle" ? "🥒 피클 AI" : "🎨 메타 뮤즈")
      );
      target.appendChild(el("span", "muted tiny", formatTime(item.created_at)));
      top.appendChild(target);
      var isDone = item.status === "done";
      top.appendChild(
        el(
          "span",
          "pill-status " + (isDone ? "done" : "pending"),
          isDone ? "답변 도착" + (item.acked ? " · 확인됨" : "") : "답변 대기"
        )
      );
      card.appendChild(top);

      card.appendChild(el("p", "office-q", item.topic || item.message || ""));
      if (isDone) {
        card.appendChild(el("div", "office-a", item.reply || "(빈 답변)"));
      } else {
        card.appendChild(el("div", "office-a waiting", "25초마다 확인하고 있어요…"));
      }
      list.appendChild(card);
    });
  }

  function sendOffice() {
    if (state.sendingOffice) return;
    var input = $("officeInput");
    var message = input.value.trim();
    if (!message) {
      input.focus();
      return;
    }
    state.sendingOffice = true;
    var button = $("officeSend");
    button.disabled = true;
    button.textContent = "보내는 중…";

    api("/api/muse-chat/send", {
      method: "POST",
      body: {
        message: message,
        target: state.officeTarget,
        channel: "office",
        meeting_turns: 1,
      },
    })
      .then(function () {
        input.value = "";
        toast(officeTargetName(state.officeTarget) + "에게 지시를 보냈어요");
        return pollOffice();
      })
      .catch(function (error) {
        handleError(error, "office");
        if (!(error instanceof UnauthorizedError)) toast("전송 실패: " + error.message);
      })
      .then(function () {
        state.sendingOffice = false;
        button.disabled = false;
        button.textContent = "보내기";
      });
  }

  // ── 탭2: 에이전트 채팅방 ────────────────────────────────────
  function applyStoredComposer() {
    var storedMode = sessionStorage.getItem(MODE_KEY);
    if (storedMode === "meeting" || storedMode === "single") state.roomMode = storedMode;
    var storedTurns = parseInt(sessionStorage.getItem(TURNS_KEY) || "", 10);
    if ([4, 6, 8].indexOf(storedTurns) !== -1) state.meetingTurns = storedTurns;
    var storedTarget = sessionStorage.getItem(TARGET_KEY);
    if (storedTarget === "muse" || storedTarget === "pickle") state.roomTarget = storedTarget;

    Array.prototype.forEach.call($("roomMode").querySelectorAll("button"), function (button) {
      button.classList.toggle("active", button.getAttribute("data-mode") === state.roomMode);
    });
    Array.prototype.forEach.call($("turnPills").querySelectorAll("button"), function (button) {
      button.classList.toggle(
        "active",
        parseInt(button.getAttribute("data-turns"), 10) === state.meetingTurns
      );
    });
    Array.prototype.forEach.call($("roomTarget").querySelectorAll("button"), function (button) {
      button.classList.toggle("active", button.getAttribute("data-target") === state.roomTarget);
    });
    updateComposer();
  }

  function updateComposer() {
    var meeting = state.roomMode === "meeting";
    $("turnPills").classList.toggle("hidden", !meeting);
    $("roomTarget").classList.toggle("hidden", meeting);
    var input = $("roomInput");
    if (meeting) {
      $("modeHint").textContent =
        "🤝 메타 뮤즈가 먼저 답하고 피클 AI와 번갈아 " + state.meetingTurns + "턴 진행해요.";
      input.placeholder = state.meetingTurns + "턴 자동 회의 주제를 적어 주세요";
    } else {
      $("modeHint").textContent =
        "💬 " + officeTargetName(state.roomTarget) + "에게 한 번만 물어봐요.";
      input.placeholder =
        officeTargetName(state.roomTarget) + "에게 한 번만 물어볼 내용을 적어 주세요";
    }
  }

  function syncRoom(forceScroll) {
    return api("/api/agent-chat/feed?channel=room&limit=100")
      .then(function (data) {
        state.room = data.items || [];
        renderRoom(forceScroll);
      })
      .catch(function (error) {
        handleError(error, "room");
      });
  }

  function agentClass(source) {
    return source === "pickle" ? "pickle" : "muse";
  }

  function agentName(source) {
    return source === "pickle" ? "피클 AI" : "메타 뮤즈";
  }

  function agentAvatar(source) {
    return source === "pickle" ? "🥒" : "🎨";
  }

  function stripMeetingHeader(text) {
    return String(text || "")
      .replace(/^\[자동 회의\s*\d+\s*\/\s*\d+\]\s*/, "")
      .split("\n")[0]
      .trim();
  }

  function addBubble(container, kind, name, avatar, timeText, chipText, text, typing) {
    var msg = el("div", "msg " + kind);
    msg.appendChild(el("div", "avatar", avatar));
    var wrap = el("div", "bubble-wrap");
    var meta = el("div", "meta");
    meta.appendChild(el("span", "name", name));
    if (timeText) meta.appendChild(el("span", null, timeText));
    if (chipText) meta.appendChild(el("span", "turn-chip", chipText));
    wrap.appendChild(meta);

    if (typing) {
      var bubble = el("div", "bubble typing");
      bubble.appendChild(el("span", null, text));
      var dots = el("span", "dots");
      dots.appendChild(el("i"));
      dots.appendChild(el("i"));
      dots.appendChild(el("i"));
      bubble.appendChild(dots);
      wrap.appendChild(bubble);
    } else {
      wrap.appendChild(el("div", "bubble", text));
    }
    msg.appendChild(wrap);
    container.appendChild(msg);
  }

  function renderRoom(forceScroll) {
    var feed = $("roomFeed");
    var nearBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 90;
    feed.innerHTML = "";

    var items = state.room;
    var pending = items.filter(function (item) {
      return item.status === "pending";
    }).length;

    if (!items.length) {
      feed.appendChild(
        el("div", "empty", "아직 대화가 없어요. 아래에서 1회 질문을 보내거나 자동 회의를 켜 보세요.")
      );
    }

    var visible = items;
    var note = $("tidyNote");
    if (state.collapsed && items.length > 6) {
      visible = items.slice(-6);
      note.textContent =
        "이전 대화 " + (items.length - visible.length) + "개는 화면에서만 접혀 있어요 · 서버 기록은 그대로예요";
      note.classList.remove("hidden");
    } else {
      note.classList.add("hidden");
    }

    visible.forEach(function (item) {
      var isMeeting = !!item.meeting_id && item.max_turns > 1;
      var chip = isMeeting ? item.turn_index + "/" + item.max_turns : "1회";
      var timeText = formatTime(item.created_at);

      if (item.turn_index === 1) {
        var mine = item.topic || stripMeetingHeader(item.message);
        if (mine) addBubble(feed, "right", "나", "🙋", timeText, chip, mine, false);
      } else if (isMeeting) {
        var toName = agentName(item.source);
        var badgeText =
          item.status === "done"
            ? "🤝 회의 " + item.turn_index + "/" + item.max_turns + " · " + toName + " 답변 도착"
            : "🤝 회의 " + item.turn_index + "/" + item.max_turns + " · " + toName + "에게 전달 중";
        feed.appendChild(el("div", "relay-badge", badgeText));
      }

      var source = item.source;
      var done = item.status === "done";
      addBubble(
        feed,
        agentClass(source),
        agentName(source),
        agentAvatar(source),
        done ? formatTime(item.replied_at || item.created_at) : timeText,
        chip,
        done ? item.reply || "(빈 답변)" : "답변을 기다려요",
        !done
      );
    });

    var status = $("roomStatus");
    if (pending > 0) {
      status.textContent = "⏳ 다음 답변을 기다려요 · 28초마다 동기화";
      status.classList.add("waiting");
    } else {
      status.textContent = "✅ 대기 중인 답변이 없어요 · 28초마다 동기화";
      status.classList.remove("waiting");
    }

    if (forceScroll || nearBottom) {
      feed.scrollTop = feed.scrollHeight;
    }
  }

  function upsertRoomItem(item) {
    var found = false;
    state.room = state.room.map(function (existing) {
      if (existing.id === item.id) {
        found = true;
        return item;
      }
      return existing;
    });
    if (!found) state.room.push(item);
  }

  function sendRoom() {
    if (state.sendingRoom) return;
    var input = $("roomInput");
    var message = input.value.trim();
    if (!message) {
      input.focus();
      return;
    }
    var meeting = state.roomMode === "meeting";
    var body = {
      message: message,
      channel: "room",
      meeting_turns: meeting ? state.meetingTurns : 1,
    };
    if (!meeting) body.target = state.roomTarget;

    state.sendingRoom = true;
    var button = $("roomSend");
    button.disabled = true;
    button.textContent = "…";

    api("/api/muse-chat/send", { method: "POST", body: body })
      .then(function (data) {
        input.value = "";
        if (data && data.item) {
          upsertRoomItem(data.item);
          renderRoom(true);
        }
        toast(
          meeting
            ? state.meetingTurns + "턴 자동 회의를 시작했어요"
            : officeTargetName(state.roomTarget) + "에게 질문을 보냈어요"
        );
        return syncRoom(true);
      })
      .catch(function (error) {
        handleError(error, "room");
        if (!(error instanceof UnauthorizedError)) toast("전송 실패: " + error.message);
      })
      .then(function () {
        state.sendingRoom = false;
        button.disabled = false;
        button.textContent = "전송";
      });
  }

  // ── 정리 / 되돌리기 (화면에서만) ─────────────────────────────
  function tidyUp() {
    if (state.room.length <= 6) {
      toast("접을 대화가 아직 없어요");
      return;
    }
    state.collapsed = true;
    renderRoom(true);
    toast("화면에서만 접었어요 · 서버 기록은 그대로예요");
  }

  function undoView() {
    if (!state.collapsed) {
      toast("되돌릴 정리가 없어요");
      return;
    }
    state.collapsed = false;
    renderRoom(true);
    toast("화면을 되돌렸어요");
  }

  // ── 이벤트 연결 ────────────────────────────────────────────
  function bindUI() {
    Array.prototype.forEach.call(document.querySelectorAll(".tab"), function (button) {
      button.addEventListener("click", function () {
        switchTab(button.getAttribute("data-tab"));
      });
    });

    $("btnLogout").addEventListener("click", logout);
    $("devLoginBtn").addEventListener("click", onDevLogin);
    $("devEmail").addEventListener("keydown", function (event) {
      if (event.key === "Enter") onDevLogin();
    });

    Array.prototype.forEach.call($("officeTarget").querySelectorAll("button"), function (button) {
      button.addEventListener("click", function () {
        state.officeTarget = button.getAttribute("data-target");
        Array.prototype.forEach.call(
          $("officeTarget").querySelectorAll("button"),
          function (other) {
            other.classList.toggle("active", other === button);
          }
        );
      });
    });
    $("officeSend").addEventListener("click", sendOffice);
    $("officeInput").addEventListener("keydown", function (event) {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") sendOffice();
    });

    Array.prototype.forEach.call($("roomMode").querySelectorAll("button"), function (button) {
      button.addEventListener("click", function () {
        state.roomMode = button.getAttribute("data-mode");
        sessionStorage.setItem(MODE_KEY, state.roomMode);
        Array.prototype.forEach.call(
          $("roomMode").querySelectorAll("button"),
          function (other) {
            other.classList.toggle("active", other === button);
          }
        );
        updateComposer();
      });
    });

    Array.prototype.forEach.call($("turnPills").querySelectorAll("button"), function (button) {
      button.addEventListener("click", function () {
        state.meetingTurns = parseInt(button.getAttribute("data-turns"), 10);
        sessionStorage.setItem(TURNS_KEY, String(state.meetingTurns));
        Array.prototype.forEach.call(
          $("turnPills").querySelectorAll("button"),
          function (other) {
            other.classList.toggle("active", other === button);
          }
        );
        updateComposer();
      });
    });

    Array.prototype.forEach.call($("roomTarget").querySelectorAll("button"), function (button) {
      button.addEventListener("click", function () {
        state.roomTarget = button.getAttribute("data-target");
        sessionStorage.setItem(TARGET_KEY, state.roomTarget);
        Array.prototype.forEach.call(
          $("roomTarget").querySelectorAll("button"),
          function (other) {
            other.classList.toggle("active", other === button);
          }
        );
        updateComposer();
      });
    });

    $("roomSend").addEventListener("click", sendRoom);
    $("roomInput").addEventListener("keydown", function (event) {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") sendRoom();
    });
    $("btnTidy").addEventListener("click", tidyUp);
    $("btnUndo").addEventListener("click", undoView);

    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState !== "visible" || !token()) return;
      if (state.tab === "office") pollOffice();
      else syncRoom(false);
    });
  }

  // ── 부팅 ────────────────────────────────────────────────────
  function boot() {
    bindUI();
    if (!relayConfigured()) {
      showScreen("config");
      return;
    }
    if (token()) {
      enterApp();
    } else {
      showScreen("login");
      initLogin();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
