'use strict';
// Info commands: !hb, !auction, !double, !site, !analyze, !puzzle, !apply, !help. Each also works as a slash command.
// Edit the wording here. Nothing in this file is secret.
const SITE = 'https://pawniac.fun';
const COLOR = 0x2f6fed;

const EMBEDS = {
  hb: {
    title: 'Hand & Brain',
    fields: [
      {name: 'About', value: 'A chess variant where, before every move, a piece type is named and the move must be made with a piece of that type. Only piece types that currently have a legal move can be named.'},
      {name: 'Ways to play', value: '**1v1:** the website names a random piece type each turn.\n**2v2:** one player on each side is the Brain and names the piece type, and their partner is the Hand and makes the move with a piece of that type.'}
    ]
  },
  auction: {
    title: 'Piece Auction',
    fields: [
      {name: 'About', value: 'Both players get the same coin budget, picked at random between 15 and 50. You take turns nominating a piece and bidding for it. The winner pays and keeps the piece. Then each player arranges their bought army on their own side.'},
      {name: 'When bidding ends', value: 'Bidding ends when both players have run out of coins, dropped out, or reached the maximum pieces they can have. If nobody bids for 3 turns in a row, the game moves on to arranging pieces with whatever each player has.'},
      {name: 'Limits', value: 'Up to 8 pawns on the second rank, and up to 7 other pieces on the back rank next to the king.'}
    ]
  },
  double: {
    title: 'Double Move',
    fields: [
      {name: 'About', value: 'White plays one opening move. After that, each side plays two moves per turn.'},
      {name: 'Special rules', value: 'There is no check and no checkmate. You may leave your king attacked.\n\nCapturing the king wins the game on the spot.\n\nCastling is allowed even through attacked squares.'},
      {name: 'Draws', value: 'Stalemate.\n\nThreefold repetition.\n\n50 moves without a capture or pawn move.\n\nBare kings.'}
    ]
  }
};

const TEXT = {
  site: 'Here\'s Pawniac\'s website : ' + SITE + ' <:pawniac_checkmate:1570743731772985354>',
  analyze: 'Get a coach-style breakdown of your games and mistakes: ' + SITE + '/analyze/ <:pawniac_thumbsup:1570821079981625545>',
  puzzle: 'Train with puzzles here: ' + SITE + '/puzzle/ <:pawniac_confused:1570743779164684389>',
  apply: 'Interested to help Pawniac? Apply on the site on ' + SITE + '/apply <:pawniac_hype:1573941755248640030>'
};
TEXT.help = 'Commands: !hb, !auction, !double, !site, !analyze, !puzzle, !apply, !help, and /profile to look up a player. The slash versions work too.';

const DESC = {
  hb: 'How Hand & Brain works', auction: 'How Piece Auction works', double: 'How Double Move works',
  site: 'Link to the Pawniac website', analyze: 'Link to game analysis', puzzle: 'Link to puzzles', apply: 'How to apply for staff', help: 'List the commands'
};
const NAMES = Object.keys(DESC);
const ALIAS = {puzzles: 'puzzle', analyse: 'analyze', handbrain: 'hb', pieceauction: 'auction', doublemove: 'double'};

// Returns what to send for a command name, or null.
function reply(EmbedBuilder, name){
  name = ALIAS[name] || name;
  if(EMBEDS[name]){ const d = EMBEDS[name]; return {embeds: [new EmbedBuilder().setColor(COLOR).setTitle(d.title).addFields(d.fields)]}; }
  if(TEXT[name]) return {content: TEXT[name]};
  return null;
}
// "!hb", "!HB please" -> "hb". Returns '' when the message is not a command.
function parseBang(content){
  const m = /^!([a-z]{2,14})\b/i.exec(String(content || '').trim());
  if(!m) return '';
  const n = m[1].toLowerCase();
  return (NAMES.indexOf(n) > -1 || ALIAS[n]) ? n : '';
}
module.exports = {NAMES, DESC, reply, parseBang};
