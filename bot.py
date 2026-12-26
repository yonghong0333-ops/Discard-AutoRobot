import asyncio
import datetime
import os

import discord
import imageio_ffmpeg
from discord.ext import tasks

CHANNEL_ID = 1489258662831587363

FOLDER = os.path.dirname(os.path.abspath(__file__))
BELL = os.path.join(FOLDER, "bell.mp3")
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()

TW = datetime.timezone(datetime.timedelta(hours=8))
# 每個整點都敲。不想半夜敲,把 range(24) 改成 range(8, 23)
HOURS = [datetime.time(hour=h, tzinfo=TW) for h in range(24)]

client = discord.Client(intents=discord.Intents.default())
tested = False


async def ring(times):
    channel = client.get_channel(CHANNEL_ID)
    vc = channel.guild.voice_client if channel else None
    if not vc or not vc.is_connected() or vc.is_playing():
        print("現在無法敲鐘")
        return
    for _ in range(times):
        if not vc.is_connected():
            return
        vc.play(discord.FFmpegPCMAudio(BELL, executable=FFMPEG))
        while vc.is_playing():
            await asyncio.sleep(0.2)


@tasks.loop(seconds=30)
async def stay():
    global tested
    try:
        channel = client.get_channel(CHANNEL_ID)
        vc = channel.guild.voice_client
        if vc and vc.is_connected():
            return
        if vc:
            await vc.disconnect(force=True)
        await channel.connect(self_mute=False, self_deaf=True, reconnect=True)
        print("已進入語音頻道")
        if not tested:
            tested = True
            await ring(1)  # 啟動時敲一下,確認有聲音
    except Exception as e:
        print("錯誤:", e)


@tasks.loop(time=HOURS)
async def chime():
    now = datetime.datetime.now(TW) + datetime.timedelta(minutes=1)
    try:
        await ring(1)  # 整點敲「噹、噹」兩下
    except Exception as e:
        print("敲鐘失敗:", e)


@client.event
async def on_ready():
    print("機器人上線:", client.user)
    if not stay.is_running():
        stay.start()
    if not chime.is_running():
        chime.start()


client.run(os.environ["DISCORD_TOKEN"])