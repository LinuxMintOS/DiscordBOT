'use strict';
// Pure functions (no Discord, no network) so they can be tested on their own. See test.js.

function norm(s){
  s = String(s || '').toLowerCase();
  try{ s = s.normalize('NFD').replace(/[̀-ͯ]/g, ''); }catch(e){}
  return s.replace(/&/g, ' and ').replace(/['’`.]/g, '').replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
}

const COUNTRY = {
  USA:'the United States', IND:'India', CHN:'China', RUS:'Russia', UZB:'Uzbekistan', UKR:'Ukraine', FID:'Russia (plays under the FIDE flag)',
  AZE:'Azerbaijan', GER:'Germany', ARM:'Armenia', POL:'Poland', NOR:'Norway', GEO:'Georgia', FRA:'France', ENG:'England', TUR:'Turkey',
  NED:'the Netherlands', KAZ:'Kazakhstan', IRI:'Iran', HUN:'Hungary', GRE:'Greece', BUL:'Bulgaria', VIE:'Vietnam', SUI:'Switzerland',
  SRB:'Serbia', SLO:'Slovenia', ROU:'Romania', MEX:'Mexico', ISR:'Israel', ESP:'Spain', DEN:'Denmark', CRO:'Croatia', BLR:'Belarus',
  BEL:'Belgium', AUT:'Austria'
};

// Names without a comma (mostly Indian players) are written the way FIDE stores them. These give a natural "First Last" order.
const DISPLAY = {
  'Praggnanandhaa R':'Rameshbabu Praggnanandhaa', 'Erigaisi Arjun':'Arjun Erigaisi', 'Gukesh D':'Gukesh Dommaraju', 'Nihal Sarin':'Nihal Sarin',
  'Pranesh M':'Pranesh M', 'Divya Deshmukh':'Divya Deshmukh', 'Aryan Chopra':'Aryan Chopra', 'Pranav, V':'Pranav V',
  'Vaishali, Rameshbabu':'Rameshbabu Vaishali'
};
const LASTOVR = {'Gukesh D':'Gukesh', 'Pranesh M':'Pranesh'};   // the name people actually use as the surname
// Short names people really use.
const ALIASES = {
  'nepomniachtchi':['nepo'], 'praggnanandhaa':['pragg', 'praggu'], 'vachier lagrave':['mvl'], 'nakamura':['naka'], 'caruana':['fabi'],
  'anand':['vishy', 'vishy anand'], 'carlsen':['magnus'], 'gukesh':['gukesh d'], 'hou':['hou yifan'], 'giri':['anish'], 'kosteniuk':['alexandra'],
  'abdusattorov':['abdusattorov nodirbek'], 'so':['wesley so']
};

function parsePlayers(text){
  const out = [];
  String(text || '').split('\n').forEach(function(line){
    const f = line.split('|').map(function(s){ return s.trim(); });
    if(f.length < 6 || !f[0]) return;
    const raw = f[0], ci = raw.indexOf(',');
    let first = '', last = raw, display;
    if(DISPLAY[raw]) display = DISPLAY[raw];
    if(ci > 0){ last = raw.slice(0, ci).trim(); first = raw.slice(ci + 1).trim(); display = display || (first + ' ' + last).trim(); }
    else {
      display = display || raw;
      const dt = display.split(' ');
      last = LASTOVR[raw] || dt[dt.length - 1]; first = dt.filter(function(w){ return w !== last; }).join(' ');
    }
    out.push({
      raw: raw, display: display.replace(/\s+/g, ' ').trim(), first: first, last: last, fed: f[1], title: f[2],
      rating: parseInt(f[3], 10) || 0, born: parseInt(f[4], 10) || 0, sex: f[5]
    });
  });
  return out;
}

// Which guesses count as correct: the full name in either order, a surname or first name that points at exactly one player, or a nickname.
function buildMatcher(players){
  const holders = {};
  players.forEach(function(p){ norm(p.raw + ' ' + p.display).split(' ').filter(function(t){ return t.length >= 3; }).forEach(function(t){ (holders[t] = holders[t] || new Set()).add(p); }); });
  return function matches(player, guess){
    const g = norm(guess); if(!g) return false;
    const orders = [norm(player.display), norm(player.first + ' ' + player.last), norm(player.last + ' ' + player.first), norm(player.raw)];
    if(orders.indexOf(g) > -1) return true;
    const lastKey = norm(player.last);
    if((ALIASES[lastKey] || []).indexOf(g) > -1) return true;
    const compact = g.replace(/ /g, '');
    if(orders.some(function(o){ return o.replace(/ /g, '') === compact; })) return true;
    if(g.length >= 3 && holders[g] && holders[g].size === 1 && holders[g].has(player)) return true;
    // A first name also counts when nobody else from the same country shares it (the country is always the first clue).
    if(g.length >= 3 && g === norm(player.first) && !players.some(function(o){ return o !== player && o.fed === player.fed && norm(o.first) === g; })) return true;
    return false;
  };
}

function decade(y){ return Math.floor(y / 10) * 10 + 's'; }
function ratingBand(r){ const lo = Math.floor(r / 50) * 50; return lo + ' to ' + (lo + 49); }
function letters(w){ return w.replace(/[^\p{L}]/gu, '').length; }
function maskLast(p){
  const l = p.last.replace(/[^\p{L}]/gu, '');
  return l.charAt(0).toUpperCase() + ' ' + new Array(Math.max(0, l.length - 1)).fill('_').join(' ');
}

// Six clues, broad to revealing. Clue n is worth 7 - n points.
function makeClues(p){
  const words = p.display.split(' ').filter(Boolean);
  return [
    'Country: ' + (COUNTRY[p.fed] || p.fed),
    'Born in the ' + decade(p.born),
    'Current rating: ' + ratingBand(p.rating),
    'Title: ' + p.title,
    'Name length: ' + words.map(function(w){ return letters(w); }).join(' + ') + ' letters',
    'Surname: ' + maskLast(p)
  ];
}
function pointsFor(clueNo){ return Math.max(1, 7 - clueNo); }

function pickPlayer(players, recent, rng){
  const pool = players.filter(function(p){ return recent.indexOf(p.raw) < 0; });
  const list = pool.length ? pool : players;
  return list[Math.floor((rng || Math.random)() * list.length)];
}

// India Standard Time helpers (the server runs in UTC)
function ist(ts){ return new Date((ts || Date.now()) + 5.5 * 3600000); }
function istMidnight(ts){ const d = ist(ts); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - 5.5 * 3600000; }
function istHM(ts){ const d = ist(ts); return d.getUTCHours() * 60 + d.getUTCMinutes(); }

// Which prompt to post next. "posts" are the texts of the bot's earlier posts, newest first (any number of them).
// A prompt that was never posted is preferred. When every prompt has been used, the one posted longest ago is chosen,
// so nothing repeats until the whole bank has been used once. Without "recycle" it returns null when the bank is used up.
function pickPrompt(bank, posts, rnd, recycle){
  rnd = rnd || Math.random;
  const lastUse = t => { const i = posts.findIndex(p => p.indexOf(t) > -1); return i; };   // -1 = never, bigger = longer ago
  const fresh = bank.filter(t => lastUse(t) === -1);
  if(fresh.length) return fresh[Math.floor(rnd() * fresh.length)];
  if(!recycle) return null;           // everything has been used: the caller decides what to do
  let worst = -1, pool = [];
  bank.forEach(t => { const i = lastUse(t); if(i > worst){ worst = i; pool = [t]; } else if(i === worst) pool.push(t); });
  return pool[Math.floor(rnd() * pool.length)];
}

module.exports = {pickPrompt, norm, parsePlayers, buildMatcher, makeClues, pointsFor, pickPlayer, ist, istMidnight, istHM, COUNTRY};
