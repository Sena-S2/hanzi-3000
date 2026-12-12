/* 초등 중국어 한자 — 클라우드 로그인·동기화 (아이디 + 비밀번호)
   학습 기록(암기·단어장·설정·오늘 진행)을 Supabase(user_progress)에 저장해
   기기끼리 이어서 공부할 수 있게 한다. 로그인하지 않으면 지금처럼 이 기기에만 남는다.

   · 웹앱(깃허브 페이지): Supabase REST API 를 fetch 로 직접 부른다.
   · 피클 미니앱: 페이지가 바깥 네트워크에 닿을 수 없어 같은 요청을 미니앱 백엔드
     (api/auth, api/state)가 대신 보낸다. index.html 에서 proxy: true 로 켠다.
   · 어떤 이유로 실패해도 학습 기록은 이 기기에 그대로 남는다. 동기화는 덧붙이는 것. */
(function (global) {
  'use strict';

  var CFG = global.HANZI_CLOUD_CONFIG || {};
  var BASE = String(CFG.url || '').replace(/\/+$/, '');
  var KEY = CFG.key || '';
  var PROXY = !!CFG.proxy;
  var EMAIL_DOMAIN = CFG.emailDomain || 'hanzi3000.local';
  var SESSION_KEY = 'cloud_session';

  var configured = PROXY || !!(BASE && KEY);

  var MESSAGES = {
    invalid_id: '아이디는 영문·숫자·밑줄(_)·점(.)으로 2~24자예요.',
    weak_password: '비밀번호는 6자 이상으로 입력해 주세요.',
    user_exists: '이미 사용 중인 아이디예요. 다른 아이디를 써 주세요.',
    bad_credentials: '아이디 또는 비밀번호가 맞지 않아요.',
    rate_limit: '시도가 잦았어요. 잠시 뒤에 다시 시도해 주세요.',
    session_expired: '로그인이 만료됐어요. 다시 로그인해 주세요.',
    offline: '인터넷 연결을 확인해 주세요. 로그인 없이도 학습은 그대로 이어져요.',
    server: '동기화 서버에 문제가 생겼어요. 잠시 뒤 다시 시도해 주세요.',
    unknown: '동기화하지 못했어요. 잠시 뒤 다시 시도해 주세요.'
  };

  function hasOwn(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }

  /* ---------------- 아이디 ---------------- */
  function cleanId(id) {
    return String(id == null ? '' : id).trim().toLowerCase();
  }

  function validId(id) {
    return /^[a-z0-9._]{2,24}$/.test(cleanId(id));
  }

  /* 화면에서 받은 아이디를 Supabase Auth 가 받는 이메일 모양으로 바꾼다.
     이미 이메일을 적었다면 그대로 쓴다. */
  function toEmail(id) {
    var v = cleanId(id);
    if (!v) return '';
    return v.indexOf('@') >= 0 ? v : v + '@' + EMAIL_DOMAIN;
  }

  /* ---------------- 세션 저장 ---------------- */
  function readSession() {
    var raw = null;
    try { raw = global.localStorage.getItem(SESSION_KEY); } catch (e) { return null; }
    if (!raw) return null;
    var s = null;
    try { s = JSON.parse(raw); } catch (e) { return null; }
    if (!s || typeof s !== 'object') return null;
    if (!s.access_token && !s.refresh_token) return null;
    return s;
  }

  function writeSession(s) {
    try {
      if (s) global.localStorage.setItem(SESSION_KEY, JSON.stringify(s));
      else global.localStorage.removeItem(SESSION_KEY);
    } catch (e) { /* 저장이 막혀도 이번 세션은 메모리 세션으로 계속한다 */ }
  }

  /* ---------------- 요청 ---------------- */
  function request(method, path, body, headers) {
    var opts = { method: method, headers: headers || {} };
    if (body !== undefined && body !== null) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    return fetch(path, opts).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        if (text) { try { data = JSON.parse(text); } catch (e) { data = null; } }
        return { status: res.status, ok: res.ok, data: data, text: text };
      });
    });
  }

  function classify(res) {
    var d = res && res.data;
    if (d && typeof d === 'object' && d.code && MESSAGES[d.code]) return d.code;
    var text = '';
    if (d && typeof d === 'object') {
      text = [d.error_code, d.code, d.msg, d.message, d.error_description, d.error].join(' ');
    } else if (typeof d === 'string') {
      text = d;
    }
    text = (text + ' ' + (res && res.text ? res.text : '')).toLowerCase();
    if (/already|exists|registered/.test(text)) return 'user_exists';
    if (/invalid login|invalid_grant|invalid credentials|invalid password/.test(text)) return 'bad_credentials';
    if (/weak|password should be|at least 6|password_too_short/.test(text)) return 'weak_password';
    if (/rate limit|too many|over_.*quota/.test(text)) return 'rate_limit';
    if (/refresh token|jwt expired|invalid claim|token has expired/.test(text)) return 'session_expired';
    if (res && res.status >= 500) return 'server';
    return 'unknown';
  }

  function messageOf(codeOrRes) {
    var code = typeof codeOrRes === 'string' ? codeOrRes : classify(codeOrRes);
    return MESSAGES[code] || MESSAGES.unknown;
  }

  function apiHeaders(token) {
    var h = { apikey: KEY };
    if (token) h.Authorization = 'Bearer ' + token;
    return h;
  }

  function normalizeAuth(res) {
    var data = (res && res.data) || {};
    var payload = data.session && data.session.access_token ? data.session : data;
    if (res && res.ok && payload && payload.access_token) {
      var expiresAt = payload.expires_at;
      if (!expiresAt) expiresAt = Math.floor(Date.now() / 1000) + (payload.expires_in || 3600);
      return {
        ok: true,
        session: {
          access_token: payload.access_token,
          refresh_token: payload.refresh_token || '',
          expires_at: expiresAt,
          user_id: (payload.user && payload.user.id) || payload.user_id || data.user_id || ''
        }
      };
    }
    if (res && res.ok) return { ok: false, code: 'unknown' };
    return { ok: false, code: classify(res) };
  }

  function authCall(mode, payload) {
    if (PROXY) {
      return request('POST', 'api/auth', {
        mode: mode,
        email: payload.email || '',
        password: payload.password || '',
        refresh_token: payload.refresh_token || ''
      }).then(normalizeAuth);
    }
    if (mode === 'signup') {
      return request('POST', BASE + '/auth/v1/signup',
        { email: payload.email, password: payload.password }, apiHeaders()).then(normalizeAuth);
    }
    if (mode === 'login') {
      return request('POST', BASE + '/auth/v1/token?grant_type=password',
        { email: payload.email, password: payload.password }, apiHeaders()).then(normalizeAuth);
    }
    return request('POST', BASE + '/auth/v1/token?grant_type=refresh_token',
      { refresh_token: payload.refresh_token }, apiHeaders()).then(normalizeAuth);
  }

  /* ---------------- 세션 유지 (만료되면 refresh) ---------------- */
  function ensure() {
    var s = readSession();
    if (!s) return Promise.resolve(null);
    var now = Math.floor(Date.now() / 1000);
    if (s.access_token && s.expires_at && s.expires_at - 90 > now) return Promise.resolve(s);
    if (!s.refresh_token) { writeSession(null); return Promise.resolve(null); }
    return authCall('refresh', { refresh_token: s.refresh_token }).then(function (res) {
      if (!res.ok) { writeSession(null); return null; }
      var next = {
        id: s.id,
        email: s.email || toEmail(s.id),
        user_id: res.session.user_id || s.user_id,
        access_token: res.session.access_token,
        refresh_token: res.session.refresh_token || s.refresh_token,
        expires_at: res.session.expires_at
      };
      writeSession(next);
      return next;
    }, function () {
      // 인터넷이 없을 때는 지금 토큰으로 한 번 더 시도해 본다(없으면 pull/push 가 실패로 돌려준다).
      return now < (s.expires_at || 0) ? s : null;
    });
  }

  /* ---------------- 로그인 / 회원가입 ---------------- */
  function signIn(id, password) {
    var key = cleanId(id);
    if (!validId(key)) return Promise.resolve({ ok: false, code: 'invalid_id' });
    if (String(password || '').length < 6) return Promise.resolve({ ok: false, code: 'weak_password' });
    return authCall('login', { email: toEmail(key), password: String(password) }).then(function (res) {
      if (!res.ok) return res;
      var s = {
        id: key,
        email: toEmail(key),
        user_id: res.session.user_id,
        access_token: res.session.access_token,
        refresh_token: res.session.refresh_token,
        expires_at: res.session.expires_at
      };
      writeSession(s);
      return { ok: true, session: s };
    }, function () { return { ok: false, code: 'offline' }; });
  }

  function signUp(id, password) {
    var key = cleanId(id);
    if (!validId(key)) return Promise.resolve({ ok: false, code: 'invalid_id' });
    if (String(password || '').length < 6) return Promise.resolve({ ok: false, code: 'weak_password' });
    return authCall('signup', { email: toEmail(key), password: String(password) }).then(function (res) {
      if (!res.ok) return res;
      var s = {
        id: key,
        email: toEmail(key),
        user_id: res.session.user_id,
        access_token: res.session.access_token,
        refresh_token: res.session.refresh_token,
        expires_at: res.session.expires_at
      };
      writeSession(s);
      return { ok: true, session: s };
    }, function () { return { ok: false, code: 'offline' }; });
  }

  function signOut() {
    writeSession(null);
  }

  /* ---------------- 진행 기록 (user_progress) ---------------- */
  function fetchRow() {
    return ensure().then(function (s) {
      if (!s) return { ok: false, code: 'session_expired' };
      if (PROXY) {
        return request('POST', 'api/state', {
          mode: 'get', access_token: s.access_token, user_id: s.user_id
        }).then(function (res) {
          if (!res.ok) return { ok: false, code: classify(res) };
          return { ok: true, row: (res.data && res.data.row) || null };
        }, function () { return { ok: false, code: 'offline' }; });
      }
      return request('GET', BASE + '/rest/v1/user_progress?select=*', null, apiHeaders(s.access_token))
        .then(function (res) {
          if (!res.ok) return { ok: false, code: classify(res) };
          var list = Array.isArray(res.data) ? res.data : [];
          var mine = null;
          for (var i = 0; i < list.length; i++) {
            if (list[i] && list[i].user_id === s.user_id) { mine = list[i]; break; }
          }
          return { ok: true, row: mine };
        }, function () { return { ok: false, code: 'offline' }; });
    });
  }

  function pushRow(row) {
    return ensure().then(function (s) {
      if (!s) return { ok: false, code: 'session_expired' };
      var body = {};
      for (var k in row) { if (hasOwn(row, k)) body[k] = row[k]; }
      body.user_id = s.user_id;
      if (PROXY) {
        return request('POST', 'api/state', {
          mode: 'save', access_token: s.access_token, row: body
        }).then(function (res) {
          if (!res.ok) return { ok: false, code: classify(res) };
          return { ok: true };
        }, function () { return { ok: false, code: 'offline' }; });
      }
      var headers = apiHeaders(s.access_token);
      headers.Prefer = 'resolution=merge-duplicates,return=minimal';
      return request('POST', BASE + '/rest/v1/user_progress', body, headers)
        .then(function (res) {
          if (res.ok) return { ok: true };
          return { ok: false, code: classify(res) };
        }, function () { return { ok: false, code: 'offline' }; });
    });
  }

  global.HANZI_CLOUD = {
    configured: configured,
    validId: validId,
    cleanId: cleanId,
    toEmail: toEmail,
    messageOf: messageOf,
    session: readSession,
    id: function () { var s = readSession(); return s && s.id ? s.id : ''; },
    restore: ensure,
    signIn: signIn,
    signUp: signUp,
    signOut: signOut,
    fetchRow: fetchRow,
    pushRow: pushRow
  };
})(typeof window !== 'undefined' ? window : this);
