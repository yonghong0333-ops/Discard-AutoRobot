const path = require('path');
const { Client, GatewayIntentBits, Events, MessageFlags } = require('discord.js');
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
  if (player.state.status !== AudioPlayerStatus.Idle) return false;
  current = createAudioResource(BELL, { inlineVolume: true });
  current.volume.setVolume(volume);
  player.play(current);
  return true;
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
      if (!tested) { tested = true; if (inHours(Date.now())) ring(); }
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

// 現在是不是在敲鐘時段內 (開機進頻道時用)
function inHours(now) {
  const start = now - (now % 3600000);
  if (!shouldRing(start)) return false;
  // 最後一個整點過後就不補敲
  return now - start < 60000 || shouldRing(start + 3600000);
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

// 註冊 /ring 指令 (只註冊在這個伺服器,馬上生效)
async function setupCommand() {
  try {
    const channel = await client.channels.fetch(CHANNEL_ID);
    await channel.guild.commands.create({ name: 'ring', description: '立刻敲鐘' });
    console.log('/ring 指令已就緒');
  } catch (e) {
    console.log('指令註冊失敗:', e.message);
  }
}

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand() || interaction.commandName !== 'ring') return;
  const connection = getVoiceConnection(interaction.guildId);
  let text = '目前不在語音頻道,稍後再試';
  if (connection?.state.status === VoiceConnectionStatus.Ready) {
    text = ring() ? '噹!' : '鐘還在響';
  }
  try {
    await interaction.reply({ content: text, flags: MessageFlags.Ephemeral });
  } catch (e) {
    console.log('回覆失敗:', e.message);
  }
});

client.once(Events.ClientReady, () => {
  console.log('機器人上線:', client.user.tag);
  stay();
  setupCommand();
  setInterval(stay, 30000);
  scheduleChime();
});

client.login(process.env.DISCORD_TOKEN);
