const http = require('http');
const url = require('url');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// ==================== CONFIGURATION ====================
// GOOGLE SIGN IN SETUP:
// 1. Go to https://console.cloud.google.com
// 2. Create a project → APIs & Services → Credentials
// 3. Create OAuth 2.0 Client ID → Web Application
// 4. Under "Authorized JavaScript origins" add: http://localhost:3000
// 5. Copy the Client ID and paste below
const GOOGLE_CLIENT_ID = '379256792253-pdokd6166c8q0qtinpvhh9httntl7oim.apps.googleusercontent.com';

// GNEWS (optional — news works without it, just opens Google News):
// Get a free key at https://gnews.io (100 req/day free)
const GNEWS_API_KEY = 'YOUR_GNEWS_API_KEY_HERE';

// CLAUDE AI (optional — leave unset to use the rule-based engine only):
// 1. Get a key at https://console.anthropic.com
// 2. Set it as an environment variable, don't paste it in here:
//    Linux/Mac/Termux: export ANTHROPIC_API_KEY="sk-ant-..."
//    then run: node server.js
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || '';
const CLAUDE_MODEL = 'claude-haiku-4-5-20251001';
// =======================================================

const PORT = process.env.PORT || 3000;
let users = {};

const server = http.createServer((req, res) => {
  const parsedUrl = url.parse(req.url, true);
  const pathname  = parsedUrl.pathname;

  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  if (pathname === '/api/config'        && req.method === 'GET')  return handleConfig(req, res);
  if (pathname === '/api/google-verify' && req.method === 'POST') return handleGoogleVerify(req, res);
  if (pathname === '/api/guest-login'   && req.method === 'POST') return handleGuestLogin(req, res);
  if (pathname === '/api/chat'          && req.method === 'POST') return handleChat(req, res);
  if (pathname === '/api/weather'       && req.method === 'POST') return handleWeather(req, res);
  if (pathname === '/api/news'          && req.method === 'POST') return handleNews(req, res);

  let filePath = path.join(__dirname, pathname === '/' ? 'index.html' : pathname);
  const extMap = { '.js':'text/javascript','.css':'text/css','.html':'text/html','.json':'application/json','.png':'image/png','.ico':'image/x-icon' };
  const contentType = extMap[path.extname(filePath)] || 'text/html';

  fs.readFile(filePath, (err, content) => {
    if (err) { res.writeHead(err.code === 'ENOENT' ? 404 : 500); res.end(err.code === 'ENOENT' ? 'Not found' : 'Server error'); }
    else { res.writeHead(200, { 'Content-Type': contentType }); res.end(content); }
  });
});

function handleConfig(req, res) {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ googleClientId: GOOGLE_CLIENT_ID }));
}

async function handleGoogleVerify(req, res) {
  let body = '';
  req.on('data', c => body += c);
  req.on('end', async () => {
    try {
      const { credential } = JSON.parse(body);
      if (!credential) throw new Error('No credential');
      const parts = credential.split('.');
      if (parts.length !== 3) throw new Error('Invalid token');
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      if (payload.aud !== GOOGLE_CLIENT_ID) throw new Error('Client ID mismatch — check your GOOGLE_CLIENT_ID in server.js');
      if (payload.exp < Date.now() / 1000) throw new Error('Token expired');
      const user = { userId: payload.sub, name: payload.name || 'User', email: payload.email || '', avatar: payload.picture || '', type: 'google', created: users[payload.sub]?.created || new Date().toISOString() };
      users[payload.sub] = user;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, token: crypto.randomBytes(32).toString('hex'), user }));
    } catch (e) {
      console.error('Google verify error:', e.message);
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: e.message }));
    }
  });
}

function handleGuestLogin(req, res) {
  const userId = 'guest_' + crypto.randomBytes(8).toString('hex');
  const user = { userId, name: 'Guest', email: '', avatar: '', type: 'guest', created: new Date().toISOString() };
  users[userId] = user;
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ success: true, token: crypto.randomBytes(32).toString('hex'), user }));
}

function handleChat(req, res) {
  let body = '';
  req.on('data', c => body += c);
  req.on('end', async () => {
    try {
      const { message, history } = JSON.parse(body);
      if (!message) throw new Error('No message');
      let reply = smartEngine(message);
      if (reply === null) {
        reply = ANTHROPIC_API_KEY ? await askClaude(message, history || []) : genericFallback();
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ reply }));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    }
  });
}

async function askClaude(message, history) {
  const messages = [
    ...history.slice(-14).map(h => ({ role: h.role === 'assistant' ? 'assistant' : 'user', content: h.content })),
    { role: 'user', content: message }
  ];
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: CLAUDE_MODEL,
      max_tokens: 800,
      system: 'You are Dabrix, a friendly, concise personal assistant. Math, unit conversions, live weather, live news, and dictionary-style definitions are already handled by the app before a message reaches you, so just focus on natural conversation, advice, and general knowledge — keep replies short and warm.',
      messages
    })
  });
  if (!r.ok) throw new Error('Claude API error: ' + await r.text());
  const data = await r.json();
  return data.content?.[0]?.text || "Sorry, I didn't quite catch that — could you rephrase?";
}

// ==================== SAFE MATH EVALUATOR ====================
// No eval() / Function() — a small tokenizer + recursive-descent parser instead.
// Supports: + - * / % ^ (power), parentheses, factorial (!), constants (pi),
// and functions: sqrt sin cos tan asin acos atan log ln abs floor ceil round pow
const MATH_CONSTANTS = { pi: Math.PI };
const MATH_FUNCTIONS = {
  sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan,
  asin: Math.asin, acos: Math.acos, atan: Math.atan,
  log: Math.log10, ln: Math.log, abs: Math.abs,
  floor: Math.floor, ceil: Math.ceil, round: Math.round, pow: Math.pow
};

function mathTokenize(expr) {
  const tokens = [];
  let i = 0;
  while (i < expr.length) {
    const c = expr[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9.]/.test(c)) {
      let j = i;
      while (j < expr.length && /[0-9.]/.test(expr[j])) j++;
      tokens.push({ type: 'num', value: parseFloat(expr.slice(i, j)) });
      i = j; continue;
    }
    if (/[a-zA-Z]/.test(c)) {
      let j = i;
      while (j < expr.length && /[a-zA-Z]/.test(expr[j])) j++;
      tokens.push({ type: 'ident', value: expr.slice(i, j).toLowerCase() });
      i = j; continue;
    }
    if ('+-*/%^(),!'.includes(c)) { tokens.push({ type: 'op', value: c }); i++; continue; }
    throw new Error('Unexpected character: ' + c);
  }
  return tokens;
}

function mathParse(tokens) {
  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];

  function parsePrimary() {
    const t = peek();
    if (!t) throw new Error('Unexpected end of expression');
    if (t.type === 'num') { next(); return t.value; }
    if (t.value === '(') {
      next();
      const v = parseAddSub();
      if (!peek() || peek().value !== ')') throw new Error('Expected )');
      next();
      return v;
    }
    if (t.value === '-') { next(); return -parsePrimary(); }
    if (t.value === '+') { next(); return parsePrimary(); }
    if (t.type === 'ident') {
      next();
      const name = t.value;
      if (peek() && peek().value === '(') {
        next();
        const args = [parseAddSub()];
        while (peek() && peek().value === ',') { next(); args.push(parseAddSub()); }
        if (!peek() || peek().value !== ')') throw new Error('Expected )');
        next();
        if (!MATH_FUNCTIONS[name]) throw new Error('Unknown function: ' + name);
        return MATH_FUNCTIONS[name](...args);
      }
      if (MATH_CONSTANTS[name] === undefined) throw new Error('Unknown identifier: ' + name);
      return MATH_CONSTANTS[name];
    }
    throw new Error('Unexpected token: ' + t.value);
  }

  function parseFactorial() {
    let v = parsePrimary();
    while (peek() && peek().value === '!') {
      next();
      const n = Math.round(v);
      if (n < 0) throw new Error('Factorial of a negative number');
      let r = 1;
      for (let k = 2; k <= n; k++) r *= k;
      v = r;
    }
    return v;
  }

  function parsePow() {
    const v = parseFactorial();
    if (peek() && peek().value === '^') { next(); return Math.pow(v, parsePow()); }
    return v;
  }

  function parseMulDiv() {
    let v = parsePow();
    while (peek() && ['*', '/', '%'].includes(peek().value)) {
      const op = next().value;
      const rhs = parsePow();
      v = op === '*' ? v * rhs : op === '/' ? v / rhs : v % rhs;
    }
    return v;
  }

  function parseAddSub() {
    let v = parseMulDiv();
    while (peek() && ['+', '-'].includes(peek().value)) {
      const op = next().value;
      const rhs = parseMulDiv();
      v = op === '+' ? v + rhs : v - rhs;
    }
    return v;
  }

  const result = parseAddSub();
  if (pos < tokens.length) throw new Error('Unexpected trailing input');
  return result;
}

function safeMathEval(expr) {
  return mathParse(mathTokenize(expr));
}

const MATH_NAME_PATTERN = /\b(sqrt|sin|cos|tan|asin|acos|atan|log|ln|abs|floor|ceil|round|pow|pi)\b/i;
const MATH_ALLOWED_CHARS = /^[\d\s+\-*/%^().,a-zA-Z!]+$/;

function tryMath(rawMessage) {
  const trimmed = rawMessage.trim();
  let candidate = null;

  const leadIn = trimmed.match(/^(?:calculate|compute|solve|evaluate|what(?:'s| is))\s+(.+)/i)?.[1];
  if (leadIn) {
    const c = leadIn.replace(/\?+$/, '').trim();
    if (MATH_ALLOWED_CHARS.test(c) && (/\d/.test(c) || MATH_NAME_PATTERN.test(c))) candidate = c;
  } else if (MATH_ALLOWED_CHARS.test(trimmed) && (/\d/.test(trimmed) || MATH_NAME_PATTERN.test(trimmed))) {
    candidate = trimmed;
  }
  if (!candidate) return null;

  try {
    const result = safeMathEval(candidate);
    if (typeof result === 'number' && isFinite(result)) {
      return `**${candidate} = ${Math.round(result * 1e8) / 1e8}**`;
    }
  } catch (_) { /* not a valid expression — let other handlers try it */ }
  return null;
}

function smartEngine(message) {
  const m = message.toLowerCase().trim();

  // Math expressions — safe parser (no eval/Function). Handles arithmetic,
  // parentheses, factorial, pi, and functions like sqrt()/sin()/log()/pow().
  const mathResult = tryMath(message);
  if (mathResult) return mathResult;

  // Square root
  const sq = m.match(/(?:sqrt|square root of)\s*(\d+(?:\.\d+)?)/i);
  if (sq) { const n = parseFloat(sq[1]); return `√${n} = **${+Math.sqrt(n).toFixed(8)}**`; }

  // Percentage
  const pct = m.match(/(\d+(?:\.\d+)?)\s*%\s*(?:of)\s*(\d+(?:\.\d+)?)/i);
  if (pct) { const r = (parseFloat(pct[1])/100)*parseFloat(pct[2]); return `${pct[1]}% of ${pct[2]} = **${r}**`; }

  // Unit conversions
  const conv = [
    [/(\d+(?:\.\d+)?)\s*kg\s*(?:to|in)\s*(?:lbs?|pounds?)/i, n => `${n} kg = **${+(n*2.20462).toFixed(3)} lbs**`],
    [/(\d+(?:\.\d+)?)\s*(?:lbs?|pounds?)\s*(?:to|in)\s*kg/i, n => `${n} lbs = **${+(n/2.20462).toFixed(3)} kg**`],
    [/(\d+(?:\.\d+)?)\s*cm\s*(?:to|in)\s*(?:inch|in)\b/i,   n => `${n} cm = **${+(n/2.54).toFixed(3)} inches**`],
    [/(\d+(?:\.\d+)?)\s*(?:inch|in)\b\s*(?:to|in)\s*cm/i,   n => `${n} in = **${+(n*2.54).toFixed(3)} cm**`],
    [/(\d+(?:\.\d+)?)\s*km\s*(?:to|in)\s*mi/i,              n => `${n} km = **${+(n*0.621371).toFixed(3)} mi**`],
    [/(\d+(?:\.\d+)?)\s*mi\s*(?:to|in)\s*km/i,              n => `${n} mi = **${+(n/0.621371).toFixed(3)} km**`],
    [/(\d+(?:\.\d+)?)\s*°?c\s*(?:to|in)\s*°?f/i,            n => `${n}°C = **${+(n*9/5+32).toFixed(1)}°F**`],
    [/(\d+(?:\.\d+)?)\s*°?f\s*(?:to|in)\s*°?c/i,            n => `${n}°F = **${+((n-32)*5/9).toFixed(1)}°C**`],
    [/(\d+(?:\.\d+)?)\s*m\s*(?:to|in)\s*ft/i,               n => `${n} m = **${+(n*3.28084).toFixed(3)} ft**`],
    [/(\d+(?:\.\d+)?)\s*ft\s*(?:to|in)\s*m\b/i,             n => `${n} ft = **${+(n/3.28084).toFixed(3)} m**`],
    [/(\d+(?:\.\d+)?)\s*l\s*(?:to|in)\s*(?:gal|gallon)/i,   n => `${n} L = **${+(n*0.264172).toFixed(3)} gal**`],
  ];
  for (const [rx, fn] of conv) { const match = m.match(rx); if (match) return fn(parseFloat(match[1])); }

  // Time / Date
  if (/\b(time|what time)\b/.test(m) && !/weather|news/.test(m)) {
    return `Current time: **${new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'})}**`;
  }
  if (/\b(date|today|what day|what's today)\b/.test(m) && !/weather/.test(m)) {
    return `Today is **${new Date().toLocaleDateString('en-US',{weekday:'long',year:'numeric',month:'long',day:'numeric'})}**.`;
  }

  // Weather trigger
  const wLoc = m.match(/(?:weather|temperature|forecast)\s+(?:in|for)\s+([a-z\s,]+)/i)?.[1]?.trim();
  if (wLoc) return `__WEATHER__:${wLoc}`;
  if (/\b(weather|forecast)\b/.test(m)) return 'Which city do you want the weather for?';

  // News trigger
  const nTopic = m.match(/(?:news|headlines)\s+(?:about|on)\s+([a-z\s]+)/i)?.[1]?.trim();
  if (nTopic) return `__NEWS__:${nTopic}`;
  if (/\b(news|headlines|latest)\b/.test(m)) return `__NEWS__:world`;

  // Wikipedia definition trigger
  const defTopic = m.match(/(?:what (?:is|are)|define|explain|tell me about)\s+(.+)/i)?.[1]?.replace(/\?$/,'').trim();
  if (defTopic && defTopic.length > 1) return `__WIKI__:${defTopic}`;

  // Greetings
  if (/^(hi|hello|hey|yo|sup|hiya|howdy)\b/.test(m)) {
    return ['Hey! What can I help you with?','Hello! Ask me anything.','Hi! Ready to help.'][Math.floor(Math.random()*3)];
  }
  if (/how are you|you okay|you good/.test(m)) return "Running great! What do you need?";
  if (/\bthank/.test(m)) return "You're welcome! Anything else?";
  if (/who (?:are|made|built|created) you/.test(m)) return "I'm **Dabrix**, your personal assistant. I can do math, unit conversions, check weather, find news, and have a conversation. What do you need?";
  if (/what can you do|your capabilities|help/.test(m)) {
    return `I can help with:\n\n🔢 **Math** — "calculate 45 × 12", "sqrt 256"\n🌡️ **Conversions** — "10 kg to lbs", "37°C to F"\n📐 **Percentages** — "15% of 200"\n🕒 **Time & Date** — "what time is it?"\n🌤️ **Weather** — "weather in Manila"\n📰 **News** — "latest news about tech"\n🔍 **Definitions** — "what is blockchain?"\n🎤 **Voice input** — tap the mic and speak\n💬 **Chat** — just talk to me!`;
  }

  // No pattern matched — let the caller decide whether to ask Claude or use a canned fallback
  return null;
}

function genericFallback() {
  return [
    `I'm not sure about that one. Try asking me to calculate something, check the weather, or define a term!`,
    `Hmm, that's outside my scope. I'm good at math, conversions, weather, news, and definitions — want to try one of those?`,
    `Not sure how to answer that. Ask me something specific like "what is machine learning?" or "weather in Tokyo"!`
  ][Math.floor(Math.random()*3)];
}

async function handleWeather(req, res) {
  let body = '';
  req.on('data', c => body += c);
  req.on('end', async () => {
    try {
      const { location } = JSON.parse(body);
      if (!location) throw new Error('Location required');
      const geoR = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(location)}&count=1`);
      const geo  = await geoR.json();
      if (!geo.results?.length) throw new Error(`"${location}" not found`);
      const { latitude, longitude, name, country } = geo.results[0];
      const wR   = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current_weather=true&timezone=auto`);
      const w    = await wR.json();
      const cw   = w.current_weather;
      const desc = {0:'Clear sky',1:'Mainly clear',2:'Partly cloudy',3:'Overcast',45:'Foggy',48:'Icy fog',51:'Light drizzle',53:'Drizzle',55:'Heavy drizzle',61:'Slight rain',63:'Moderate rain',65:'Heavy rain',71:'Light snow',73:'Moderate snow',75:'Heavy snow',80:'Rain showers',81:'Showers',82:'Heavy showers',95:'Thunderstorm',99:'Thunderstorm + hail'};
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ location:`${name}, ${country}`, temp:cw.temperature, windspeed:cw.windspeed, condition:desc[cw.weathercode]||'Unknown', isDay:cw.is_day }));
    } catch (e) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    }
  });
}

async function handleNews(req, res) {
  let body = '';
  req.on('data', c => body += c);
  req.on('end', async () => {
    try {
      const { query } = JSON.parse(body);
      if (!query) throw new Error('Query required');
      if (!GNEWS_API_KEY || GNEWS_API_KEY === 'YOUR_GNEWS_API_KEY_HERE') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ fallback: true, url: `https://news.google.com/search?q=${encodeURIComponent(query)}` }));
        return;
      }
      const r    = await fetch(`https://gnews.io/api/v4/search?q=${encodeURIComponent(query)}&lang=en&max=5&apikey=${GNEWS_API_KEY}`);
      const data = await r.json();
      if (!r.ok) throw new Error('News API error');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ articles: data.articles.map(a => ({ title:a.title, description:a.description, url:a.url, source:a.source.name, publishedAt:a.publishedAt })) }));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    }
  });
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n✅  Dabrix running → http://localhost:${PORT}`);
  console.log(`\n📋  Setup status:`);
  console.log(`    ${GOOGLE_CLIENT_ID === '379256792253-pdokd6166c8q0qtinpvhh9httntl7oim.apps.googleusercontent.com' ? '❌ Google Client ID not set' : '✅ Google Sign In ready'}`);
  console.log(`    ${GNEWS_API_KEY    === 'YOUR_GNEWS_API_KEY_HERE'    ? '⚠️  GNews key not set (Google News fallback active)' : '✅ GNews ready'}`);
  console.log(`    ${ANTHROPIC_API_KEY ? '✅ Claude AI active (' + CLAUDE_MODEL + ')' : 'ℹ️  No ANTHROPIC_API_KEY set — rule-based fallback only'}\n`);
});
