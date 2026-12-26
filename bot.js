require('dotenv').config();
const path = require('path');
const { Client, GatewayIntentBits, Events } = require('discord.js');
const {
  joinVoiceChannel, getVoiceConnection, createAudioPlayer, createAudioResource,
  AudioPlayerStatus, VoiceConnectionStatus, NoSubscriberBehavior,
} = require('@discordjs/voice');
process.env.FFMPEG_PATH = require('ffmpeg-static');

const CHANNEL_ID = '1489258662831587363';
const BELL = path.join(__dirname, 'bell.mp3');
const NORMAL = 1.0; // 沒人說話的音量
const QUIET = 0.2;  // 有人說話的音量

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates],
});
const player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Pause } });
const speaking = new Set();
let current = null;
let tested = false;

function updateVolume() {
  current?.volume.setVolume(speaking.size ? QUIET : NORMAL);
}

function ring() {
  if (player.state.status !== AudioPlayerStatus.Idle) return;
  current = createAudioResource(BELL, { inlineVolume: true });
  updateVolume();
  player.play(current);
}

async function stay() {
  try {
    const channel = await client.channels.fetch(CHANNEL_ID);
    let connection = getVoiceConnection(channel.guild.id);
    if (connection && connection.state.status !== VoiceConnectionStatus.Disconnected
        && connection.state.status !== VoiceConnectionStatus.Destroyed) return;
    connection?.destroy();
    speaking.clear();

    connection = joinVoiceChannel({
      channelId: channel.id,
      guildId: channel.guild.id,
      adapterCreator: channel.guild.voiceAdapterCreator,
      selfDeaf: false, // 要聽得到,才知道有人說話
      selfMute: false,
    });
    connection.subscribe(player);
    connection.on('error', (e) => console.log('連線錯誤:', e.message));
    connection.receiver.speaking.on('start', (id) => {
      if (client.users.cache.get(id)?.bot) return;
      speaking.add(id);
      updateVolume();
    });
    connection.receiver.speaking.on('end', (id) => {
      speaking.delete(id);
      updateVolume();
    });
    connection.once(VoiceConnectionStatus.Ready, () => {
      console.log('已進入語音頻道');
      if (!tested) { tested = true; ring(); }
    });
  } catch (e) {
    console.log('錯誤:', e.message);
  }
}

// 每個整點敲一次
function scheduleChime() {
  const wait = 3600000 - (Date.now() % 3600000);
  setTimeout(() => { ring(); setTimeout(scheduleChime, 1000); }, wait);
}

player.on('error', (e) => console.log('播放錯誤:', e.message));

client.once(Events.ClientReady, () => {
  console.log('機器人上線:', client.user.tag);
  stay();
  setInterval(stay, 30000);
  scheduleChime();
});

client.login(process.env.DISCORD_TOKEN);