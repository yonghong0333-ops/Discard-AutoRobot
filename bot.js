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
const DOWN_SEC = 1;    // 幾秒內從大聲降到小聲
const UP_SEC = 3;      // 幾秒內從小聲升回大聲
const SILENCE_SEC = 5; // 安靜超過幾秒才開始放大
const TICK_MS = 50;

// 平日以外的放假日 (週末不用列)。2028 年起要自己補
const HOLIDAYS = new Set([
  '2027-01-01', '2027-02-04', '2027-02-05', '2027-02-08', '2027-02-09',
  '2027-02-10', '2027-03-01', '2027-04-05', '2027-04-06', '2027-04-30',
  '2027-06-09', '2027-09-15', '2027-09-28', '2027-10-11', '2027-10-25',
  '2027-12-24', '2027-12-31',
]);

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates],
});
const player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Pause } });
const speaking = new Set();
let current = null;
let tested = false;
let volume = NORMAL;
let lastSpoke = 0;

// 每 50 毫秒調一小格,音量呈直線變化
setInterval(() => {
  const step = (NORMAL - QUIET) * (TICK_MS / 1000);
  if (speaking.size) {
    lastSpoke = Date.now();
    volume = Math.max(QUIET, volume - step / DOWN_SEC);
  } else if (Date.now() - lastSpoke >= SILENCE_SEC * 1000) {
    volume = Math.min(NORMAL, volume + step / UP_SEC);
  }
  current?.volume.setVolume(volume);
}, TICK_MS);

function ring() {
  if (player.state.status !== AudioPlayerStatus.Idle) return;
  current = createAudioResource(BELL, { inlineVolume: true });
  current.volume.setVolume(volume);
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
    });
    connection.receiver.speaking.on('end', (id) => {
      if (speaking.delete(id)) lastSpoke = Date.now();
    });
    connection.once(VoiceConnectionStatus.Ready, () => {
      console.log('已進入語音頻道');
      if (!tested) { tested = true; ring(); }
    });
  } catch (e) {
    console.log('錯誤:', e.message);
  }
}

// 這個整點要不要敲 (用台灣時間判斷)
function shouldRing(time) {
  const tw = new Date(time + 8 * 3600000);
  const hour = tw.getUTCHours();
  // 00:00 算前一天的最後一次
  const day = hour === 0 ? new Date(tw.getTime() - 86400000) : tw;
  const off = day.getUTCDay() === 0 || day.getUTCDay() === 6
    || HOLIDAYS.has(day.toISOString().slice(0, 10));
  if (off) return hour === 0 || hour >= 8; // 假日 08:00 - 00:00
  return hour >= 7 && hour <= 22;          // 平日 07:00 - 22:00
}

function scheduleChime() {
  const wait = 3600000 - (Date.now() % 3600000);
  setTimeout(() => {
    const hourStart = Math.round(Date.now() / 3600000) * 3600000;
    if (shouldRing(hourStart)) ring();
    setTimeout(scheduleChime, 1000);
  }, wait);
}

player.on('error', (e) => console.log('播放錯誤:', e.message));

client.once(Events.ClientReady, () => {
  console.log('機器人上線:', client.user.tag);
  stay();
  setInterval(stay, 30000);
  scheduleChime();
});

client.login(process.env.DISCORD_TOKEN);
