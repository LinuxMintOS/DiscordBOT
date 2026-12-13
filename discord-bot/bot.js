'use strict';
// Pawniac Discord bot: welcome ping, /profile, Guess the player, dead-chat reviver. Runs on GitHub Actions (see .github/workflows/discordbot.yml).
const fs = require('fs'), path = require('path');
const {Client, GatewayIntentBits, EmbedBuilder, AttachmentBuilder, PermissionFlagsBits, SlashCommandBuilder, Events} = require('discord.js');
const L = require('./logic');
const CMD = require('./commands');

const env = process.env;
// Settings live in config.json (nothing in it is secret). The only secret is DISCORD_TOKEN. Environment variables, if set, win over config.json.
const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
const TOKEN = env.DISCORD_TOKEN, GUILD = env.DISCORD_GUILD_ID || cfg.guildId || '';
let WELCOME = env.WELCOME_CHANNEL_ID || cfg.welcome || '', GUESS = env.GUESS_CHANNEL_ID || cfg.guess || '', CHAT = env.CHAT_CHANNEL_ID || cfg.chat || '';   // a name or an ID; turned into an ID once the bot is online
const GUESS_AT = String(env.GUESS_AT_IST || cfg.guessAtIST || '20:00').split(':'), GUESS_MIN = (+GUESS_AT[0] || 20) * 60 + (+GUESS_AT[1] || 0);
const num = (v, d) => (v === undefined || v === null || v === '' || isNaN(+v)) ? d : +v;
const MAX_REVIVES = num(env.MAX_REVIVES_PER_DAY ?? cfg.maxRevivesPerDay, 8), FROM_H = num(env.REVIVE_FROM_HOUR ?? cfg.reviveFromHour, 0), TO_H = num(env.REVIVE_TO_HOUR ?? cfg.reviveToHour, 24), EVERY_H = num(env.REVIVE_EVERY_HOURS ?? cfg.reviveEveryHours, 3);   // one question or hot take every 3 hours, whether or not chat is quiet
const RUN_MIN = +env.RUN_MINUTES || 330, CLUE_MS = num(env.CLUE_SECONDS ?? cfg.clueSeconds, 30) * 1000;
const DB = 'https://anythingchess-46f24-default-rtdb.firebaseio.com/hb';
if(!TOKEN){ console.error('DISCORD_TOKEN is not set'); process.exit(1); }

const players = L.parsePlayers(fs.readFileSync(path.join(__dirname, 'data/guess_players.txt'), 'utf8'));
const matches = L.buildMatcher(players);
const prompts = JSON.parse(fs.readFileSync(path.join(__dirname, 'data/prompts.json'), 'utf8'));

const client = new Client({intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent]});
const log = (...a) => console.log(new Date().toISOString(), ...a);
require('./staff').install(client, PermissionFlagsBits, log);   // !staffsetup (staff channel + Trial Mod role)

// ---------------- /profile ----------------
async function getJson(p){
  const r = await fetch(DB + '/' + p + '.json');
  if(!r.ok) throw new Error('database ' + r.status);
  return r.json();
}
async function resolveName(input){
  const n = String(input || '').trim().replace(/^@/, '');
  if(!/^[A-Za-z0-9_]{3,20}$/.test(n)) return null;
  try{ if(await getJson('account/' + n)) return n; }catch(e){ log('lookup error', e.message); }
  // any capitalisation: accountLower/<lowercase> holds the account's uid, usernameByUid/<uid> holds the exact name
  try{
    const uid = await getJson('accountLower/' + n.toLowerCase());
    if(typeof uid === 'string'){ const exact = await getJson('usernameByUid/' + uid); if(typeof exact === 'string' && exact) return exact; }
  }catch(e){ log('lookup error', e.message); }
  // last resort: look for the same name in a different case in every public list of players
  const lower = n.toLowerCase();
  for(const node of ['leaderboardStd', 'leaderboard', 'leaderboardAuc', 'leaderboardDbl', 'profile', 'stats', 'titles', 'country']){
    try{
      const keys = Object.keys((await getJson(node + '?shallow=true')) || {});
      const hit = keys.find(k => k.toLowerCase() === lower);
      if(hit) return hit;
    }catch(e){ log('lookup error in ' + node, e.message); }
  }
  log('profile lookup: no player found for "' + n + '"');
  return null;
}
function flag(code){
  if(!/^[A-Za-z]{2}$/.test(code || '')) return '';
  return String.fromCodePoint(...code.toUpperCase().split('').map(c => 0x1F1E6 + c.charCodeAt(0) - 65));
}
function countryName(code){ try{ return new Intl.DisplayNames(['en'], {type: 'region'}).of(code.toUpperCase()); }catch(e){ return code; } }
async function profileEmbed(name){
  const enc = encodeURIComponent(name);
  const [prof, hb, std, auc, dbl, stats, title, country] = await Promise.all(
    ['profile', 'leaderboard', 'leaderboardStd', 'leaderboardAuc', 'leaderboardDbl', 'stats', 'titles', 'country'].map(n => getJson(n + '/' + enc).catch(() => null)));
  const rate = v => (v && v.games > 0) ? '**' + (Number(v.rating) || 1200) + '** (' + v.games + ' games)' : 'no rated games';
  const rec = k => { const s = (stats || {})[k]; return s ? (s.w | 0) + 'W ' + (s.l | 0) + 'L ' + (s.d | 0) + 'D' : '0W 0L 0D'; };
  const e = new EmbedBuilder().setColor(0x2f6fed).setTitle((title ? title + ' ' : '') + name).setURL('https://pawniac.fun/profile/' + enc + '/')
    .addFields(
      {name: 'Standard', value: rate(std), inline: true},
      {name: 'Hand & Brain', value: rate(hb), inline: true},
      {name: 'Piece Auction', value: rate(auc), inline: true},
      {name: 'Double Move', value: rate(dbl), inline: true},
      {name: 'Records', value: 'Standard ' + rec('std') + '\nHand & Brain ' + rec('hb') + '\nTeam ' + rec('team'), inline: false});
  const bio = prof && prof.bio ? String(prof.bio).slice(0, 160) : '';
  const bits = [];
  if(country) bits.push((flag(country) + ' ' + countryName(country)).trim());
  if(prof && prof.joined) bits.push('Joined ' + new Date(prof.joined).toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: 'numeric'}));
  if(bio) e.setDescription(bio);
  if(bits.length) e.setFooter({text: bits.join('  |  ')});
  return e;
}

// Profile picture: the site stores it as a data URL at hb/avatar/<name>. Returns an attachment, or null when there is none.
async function avatarFile(name){
  try{
    const d = await getJson('avatar/' + encodeURIComponent(name));
    const m = typeof d === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+\/=]+)$/.exec(d);
    if(!m) return null;
    return new AttachmentBuilder(Buffer.from(m[2], 'base64'), {name: 'avatar.' + (m[1] === 'jpeg' ? 'jpg' : m[1])});
  }catch(e){ return null; }
}

// ---------------- Guess the player ----------------
let round = null; const recent = [];
function clueEmbed(r){
  const n = r.shown;
  return new EmbedBuilder().setColor(0xf2a900).setTitle('Guess the player: clue ' + n + ' of 6')
    .setDescription('**' + r.clues[n - 1] + '**\n\nGuess right now for **' + L.pointsFor(n) + '** point' + (L.pointsFor(n) === 1 ? '' : 's') + '. Just type the name in this channel.')
    .setFooter({text: r.clues.slice(0, n - 1).map((c, i) => (i + 1) + '. ' + c).join('  |  ') || 'Surname alone is fine.'});
}
async function startRound(channel){
  if(round) return false;
  const player = L.pickPlayer(players, recent); recent.push(player.raw); if(recent.length > 60) recent.shift();
  round = {player, clues: L.makeClues(player), shown: 0, channel, timer: null, done: false};
  await channel.send({embeds: [new EmbedBuilder().setColor(0xf2a900).setTitle('Guess the player').setDescription('A top player is hiding. I will give a clue every ' + Math.round(CLUE_MS / 1000) + ' seconds, six in all. The sooner you guess, the more points you get. First correct answer wins.')]});
  await nextClue();
  return true;
}
async function nextClue(){
  const r = round; if(!r || r.done) return;
  r.shown++;
  await r.channel.send({embeds: [clueEmbed(r)]}).catch(e => log('send failed', e.message));
  r.timer = setTimeout(r.shown < 6 ? nextClue : endRound, CLUE_MS);
}
async function endRound(){
  const r = round; if(!r || r.done) return;
  r.done = true; round = null; clearTimeout(r.timer);
  await r.channel.send('Time is up. Nobody got it. It was **' + r.player.display + '** (' + r.player.title + ', ' + r.player.rating + ').').catch(() => {});
}
async function handleGuess(msg){
  const r = round;
  if(!r || r.done || msg.channelId !== r.channel.id || msg.author.bot || msg.content.length > 60) return;
  if(!matches(r.player, msg.content)) return;
  r.done = true; round = null; clearTimeout(r.timer);
  const pts = L.pointsFor(r.shown);
  await msg.react('✅').catch(() => {});
  await r.channel.send('Correct, ' + msg.author.toString() + '! It was **' + r.player.display + '** (' + r.player.title + ', ' + r.player.rating + '). **+' + pts + '** point' + (pts === 1 ? '' : 's') + ' (clue ' + r.shown + ' of 6).').catch(() => {});
}
async function ranToday(channel){
  const since = L.istMidnight(Date.now());
  const msgs = await channel.messages.fetch({limit: 50});
  return [...msgs.values()].some(m => m.author.id === client.user.id && m.createdTimestamp >= since && m.embeds.some(e => e.title === 'Guess the player'));
}
async function scheduleTick(){
  try{
    if(!GUESS || round) return;
    const hm = L.istHM(Date.now());
    if(hm < GUESS_MIN || hm >= GUESS_MIN + 20) return;
    const ch = await client.channels.fetch(GUESS);
    if(await ranToday(ch)) return;
    log('starting the daily Guess the player');
    await startRound(ch);
  }catch(e){ log('schedule error', e.message); }
}

// ---------------- dead-chat reviver ----------------
const HOT_RE = /^@here \*\*(Hot take|Question):\*\* /;
let revPosts = null;   // every earlier hot take / question of the bot, newest first (read once, then kept up to date)
async function scanPosts(ch){
  const posts = []; let before;
  for(let i = 0; i < 40; i++){      // up to 4000 messages back
    const batch = await ch.messages.fetch(before ? {limit: 100, before} : {limit: 100});
    if(!batch.size) break;
    const arr = [...batch.values()];
    arr.forEach(m => { if(m.author.id === client.user.id && HOT_RE.test(m.content)) posts.push({ts: m.createdTimestamp, content: m.content}); });
    before = arr[arr.length - 1].id;
  }
  return posts.sort((a, b) => b.ts - a.ts);
}
// tells the staff channel once (not again after a restart) that a kind of prompt is used up
async function tellOut(type){
  try{
    const mark = 'Out of ' + (type === 'Hot take' ? 'hot takes' : 'questions');
    const sc = client.channels.cache.find(c => c.name === 'staff-chat' && c.isTextBased && c.isTextBased());
    if(!sc){ log(mark + ' (no staff-chat channel to tell)'); return; }
    const recent = [...(await sc.messages.fetch({limit: 50})).values()];
    if(recent.some(m => m.author.id === client.user.id && m.content.indexOf(mark) === 0)) return;
    await sc.send(mark + ': the chat reviver has asked every one in data/prompts.json. Add more there to keep it going (it stops asking that kind until you do).');
    log(mark);
  }catch(e){ log('tellOut error', e.message); }
}
async function reviveTick(){
  try{
    if(!CHAT || round) return;   // no hot take or question in the middle of a Guess the player round
    const now = Date.now(), h = L.ist(now).getUTCHours();
    if(h < FROM_H || h >= TO_H) return;
    const ch = await client.channels.fetch(CHAT);
    if(!revPosts) revPosts = await scanPosts(ch);
    const mine = revPosts;
    if(mine.filter(m => m.ts >= L.istMidnight(now)).length >= MAX_REVIVES) return;
    if(mine[0] && now - mine[0].ts < EVERY_H * 3600000 - 6 * 60000) return;   // 6 minutes of slack so the 5 minute check does not drift
    const lastType = mine[0] ? HOT_RE.exec(mine[0].content)[1] : 'Hot take';   // so the first post is a question
    const used = mine.map(m => m.content);
    let type = lastType === 'Hot take' ? 'Question' : 'Hot take', text = L.pickPrompt(prompts[type === 'Hot take' ? 'hot' : 'question'], used);
    if(text === null){        // this kind is used up: say so, and carry on with the other kind if it has any left
      await tellOut(type);
      type = type === 'Hot take' ? 'Question' : 'Hot take';
      text = L.pickPrompt(prompts[type === 'Hot take' ? 'hot' : 'question'], used);
      if(text === null){ await tellOut(type); return; }
    }
    const sent = await ch.send({content: '@here **' + type + ':** ' + text, allowedMentions: {parse: ['everyone']}});
    revPosts.unshift({ts: sent.createdTimestamp || now, content: sent.content || ('@here **' + type + ':** ' + text)});
    if(type === 'Hot take'){ await sent.react('👍').catch(() => {}); await sent.react('👎').catch(() => {}); }
    log('posted a ' + type);
  }catch(e){ log('revive error', e.message); }
}

// ---------------- wiring ----------------
client.on(Events.GuildMemberAdd, async member => {
  try{
    if(!WELCOME || member.user.bot) return;
    const ch = await client.channels.fetch(WELCOME);
    await ch.send({content: 'Hi ' + member.toString() + '! Welcome to Pawniac\'s Discord server. Hope you enjoy your stay here and on the website.', allowedMentions: {users: [member.id]}});
  }catch(e){ log('welcome error', e.message); }
});
client.on(Events.MessageCreate, m => {
  if(m.author.bot) return;
  const c = CMD.parseBang(m.content);
  if(c){ const out = CMD.reply(EmbedBuilder, c); if(out) m.reply(Object.assign({allowedMentions: {repliedUser: false}}, out)).catch(e => log('command reply error', e.message)); return; }
  handleGuess(m).catch(e => log('guess error', e.message)); });
client.on(Events.InteractionCreate, async i => {
  try{
    if(!i.isChatInputCommand()) return;
    if(CMD.NAMES.indexOf(i.commandName) > -1){ await i.reply(CMD.reply(EmbedBuilder, i.commandName)); return; }
    if(i.commandName === 'profile'){
      await i.deferReply();
      const name = await resolveName(i.options.getString('username', true));
      if(!name){ await i.editReply('I could not find that player. Check the username and try again.'); return; }
      const [emb, pic] = await Promise.all([profileEmbed(name), avatarFile(name)]);
      if(pic) emb.setThumbnail('attachment://' + pic.name);
      await i.editReply(pic ? {embeds: [emb], files: [pic]} : {embeds: [emb]});
    } else if(i.commandName === 'guess'){
      const ch = GUESS ? await client.channels.fetch(GUESS) : i.channel;
      if(round){ await i.reply({content: 'A round is already running.', ephemeral: true}); return; }
      await i.reply({content: 'Starting a round in ' + ch.toString() + '.', ephemeral: true});
      await startRound(ch);
    }
  }catch(e){
    log('command error', e.message);
    try{ const t = 'Something went wrong. Try again in a moment.'; if(i.deferred || i.replied) await i.editReply(t); else await i.reply({content: t, ephemeral: true}); }catch(x){}
  }
});

// A channel can be given by ID or by name (with or without the #). Returns the ID, or '' if it cannot be found.
async function findChannel(guild, ref, what){
  ref = String(ref || '').trim().replace(/^#/, '');
  if(!ref) return '';
  if(/^\d{15,25}$/.test(ref)) return ref;
  const all = await guild.channels.fetch();
  const hit = [...all.values()].find(ch => ch && ch.isTextBased() && !ch.isThread() && ch.name.toLowerCase() === ref.toLowerCase());
  if(!hit) log('WARNING: no channel called "' + ref + '" for ' + what + '. That feature is off until config.json names a real channel.');
  return hit ? hit.id : '';
}
client.once(Events.ClientReady, async c => {
  log('logged in as', c.user.tag);
  const guild = GUILD ? await c.guilds.fetch(GUILD) : c.guilds.cache.first();
  if(!guild){ log('The bot is not in any server yet. Invite it first.'); process.exit(1); }
  log('server:', guild.name);
  WELCOME = await findChannel(guild, WELCOME, 'the welcome ping');
  GUESS = await findChannel(guild, GUESS, 'Guess the player');
  CHAT = await findChannel(guild, CHAT, 'the chat reviver');
  const cmds = [
    new SlashCommandBuilder().setName('profile').setDescription('Show a Pawniac player profile').addStringOption(o => o.setName('username').setDescription('Pawniac username').setRequired(true)),
    ...CMD.NAMES.map(n => new SlashCommandBuilder().setName(n).setDescription(CMD.DESC[n])),
    new SlashCommandBuilder().setName('guess').setDescription('Staff: start a Guess the player round now').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  ].map(x => x.toJSON());
  try{
    await guild.commands.set(cmds);
    log('commands registered');
  }catch(e){ log('command registration failed', e.message); }
  setInterval(scheduleTick, 30000); setInterval(reviveTick, 5 * 60000); setTimeout(reviveTick, 20000);
  // stop cleanly before the GitHub job limit; the workflow starts the next run
  setTimeout(async function bye(){
    if(round){ setTimeout(bye, 15000); return; }
    log('time to hand over to the next run'); await client.destroy(); process.exit(0);
  }, RUN_MIN * 60000);
});
process.on('unhandledRejection', e => log('unhandled', e && e.message));
client.login(TOKEN);
