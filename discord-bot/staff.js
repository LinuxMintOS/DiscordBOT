'use strict';
// !staffsetup: makes a private staff channel and a "Trial Mod" role, then gives the role to the trial mods listed in config.json.
// Only the server owner or an Administrator can run it. Running it again reuses what exists and gives the role to anyone missing it.
const ROLE_NAME = 'Trial Mod', CHANNEL_NAME = 'staff-chat';

// Discord usernames (not display names) that get the Trial Mod role. Edit this list to add or remove people.
const TRIAL_MODS = ['Tabiyal', 'jhon_prime.', 'Aethan0094', 'altv1ntyl', 'theghuslu_kfc'];

// What the Trial Mod role may do: look after chat, time people out and talk in the staff channel.
// It cannot kick, ban, manage roles or channels. Kicks and bans go through the owner during the trial.
const ROLE_PERMS = ['ViewChannel', 'SendMessages', 'ReadMessageHistory', 'EmbedLinks', 'AttachFiles', 'AddReactions',
                    'ManageMessages', 'ModerateMembers'];

function canRun(member, guild){
  return !!member && (member.id === guild.ownerId || member.permissions.has('Administrator'));
}

async function findMember(guild, name){
  const want = String(name).toLowerCase();
  const list = await guild.members.fetch({query: want, limit: 10});
  return [...list.values()].find(m => m.user.username.toLowerCase() === want) || null;
}

async function setup(guild, names, botId, PermissionFlagsBits){
  const out = {role: '', channel: '', given: [], already: [], missing: [], failed: []};
  const bits = ROLE_PERMS.map(p => PermissionFlagsBits[p]);

  let role = guild.roles.cache.find(r => r.name === ROLE_NAME);
  if(role) out.role = 'already existed';
  else { role = await guild.roles.create({name: ROLE_NAME, permissions: bits, mentionable: true, reason: 'Trial moderators'}); out.role = 'created'; }

  let ch = guild.channels.cache.find(c => c.name === CHANNEL_NAME && c.type === 0);
  if(ch) out.channel = 'already existed';
  else {
    ch = await guild.channels.create({name: CHANNEL_NAME, type: 0, topic: 'Private chat for the Pawniac staff', reason: 'Staff channel',
      permissionOverwrites: [
        {id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel]},
        {id: role.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory]},
        {id: botId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory]}
      ]});
    out.channel = 'created';
  }
  out.channelId = ch.id;

  for(const n of names){
    try{
      const m = await findMember(guild, n);
      if(!m){ out.missing.push(n); continue; }
      if(m.roles.cache.has(role.id)){ out.already.push(n); continue; }
      await m.roles.add(role, 'Trial moderator');
      out.given.push(n);
    }catch(e){ out.failed.push(n + ' (' + e.message + ')'); }
  }
  return out;
}

function summary(o){
  const l = ['**Staff setup**', 'Role "' + ROLE_NAME + '": ' + o.role, 'Channel <#' + o.channelId + '>: ' + o.channel];
  if(o.given.length) l.push('Gave the role to: ' + o.given.join(', '));
  if(o.already.length) l.push('Already had it: ' + o.already.join(', '));
  if(o.missing.length) l.push('Not found in this server (not joined, or the username is different): ' + o.missing.join(', '));
  if(o.failed.length) l.push('Could not give the role: ' + o.failed.join('; ') + '. Move the bot\'s role above "' + ROLE_NAME + '" in Server settings > Roles.');
  return l.join('\n');
}

// hooks the !staffsetup command into the bot
function install(client, PermissionFlagsBits, log){
  client.on('messageCreate', m => {
    if(m.author.bot || !m.guild || !/^!staffsetup\b/i.test(m.content.trim())) return;
    (async () => {
      if(!canRun(m.member, m.guild)){ await m.reply({content: 'Only the server owner or an admin can run this.', allowedMentions: {repliedUser: false}}); return; }
      const out = await setup(m.guild, TRIAL_MODS, client.user.id, PermissionFlagsBits);
      await m.reply({content: summary(out), allowedMentions: {parse: [], repliedUser: false}});
    })().catch(e => { log('staffsetup error', e.message); m.reply('Could not finish: ' + e.message + '. The bot needs the Manage Roles and Manage Channels permissions.').catch(() => {}); });
  });
}

module.exports = {TRIAL_MODS, install, ROLE_NAME, CHANNEL_NAME, ROLE_PERMS, canRun, findMember, setup, summary};
