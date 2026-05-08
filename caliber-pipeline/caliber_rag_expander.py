import os
import uuid
import subprocess
from youtube_transcript_api import YouTubeTranscriptApi
from openai import OpenAI
from qdrant_client import QdrantClient
from qdrant_client.models import PointStruct, VectorParams, Distance

# --- 配置区 ---
QDRANT_URL = os.environ.get("QDRANT_URL", "http://101.43.57.129:6333")
COLLECTION_NAME = "caliber_youtube_knowledge_v3"
ALIYUN_API_KEY = "OPENAI_API_KEY_REMOVED"
ALIYUN_BASE_URL = "https://dashscope.aliyuncs.com/compatible-mode/v1"

# 只处理本次新增频道（不重跑其它频道）
NEW_CHANNEL_URL = "https://youtube.com/@thatpickleballguy?si=ZKC1cjxtxhMamUfr"
TARGET_CHANNELS = [NEW_CHANNEL_URL]
VIDEOS_PER_CHANNEL = 5  # 每个频道按「热门」排序取前 5 个视频

# --- 初始化 ---
client = OpenAI(api_key=ALIYUN_API_KEY, base_url=ALIYUN_BASE_URL)
qdrant_client = QdrantClient(url=QDRANT_URL, timeout=60)

def get_embedding(text):
    text = text.replace("\n", " ")
    return client.embeddings.create(input=[text], model="text-embedding-v3").data[0].embedding

def popular_uploads_tab_url(channel_url: str) -> str:
    """频道「视频」页 + 按播放量/热门排序，便于与 yt-dlp youtubetab:sort=popular 一致。"""
    u = channel_url.strip().split("?", 1)[0].rstrip("/")
    if "/videos" in u:
        if "sort=p" in u:
            return u
        sep = "&" if "?" in u else "?"
        return f"{u}{sep}sort=p"
    return f"{u}/videos?sort=p"


def get_channel_videos(channel_url, limit=5):
    playlist_url = popular_uploads_tab_url(channel_url)
    print(f"🔍 正在从 {playlist_url} 提取热门视频列表（前 {limit} 个）...")
    cmd = [
        "yt-dlp",
        "--flat-playlist",
        "--playlist-end", str(limit),
        "--print", "%(id)s|%(title)s",  # 强行按 竖线 分隔，绝不弄混
        "--no-warnings",                # 屏蔽所有网络超时警告，防止污染结果
        "--extractor-args", "youtubetab:sort=popular",
        playlist_url,
    ]
    try:
        result = subprocess.check_output(cmd, stderr=subprocess.STDOUT, text=True).split('\n')
        videos = []
        for line in result:
            if "|" in line:
                v_id, v_title = line.split("|", 1)
                videos.append({"id": v_id.strip(), "title": v_title.strip()})
        print(f"✅ 成功找到 {len(videos)} 个视频")
        return videos
    except Exception as e:
        print(f"❌ yt-dlp 获取列表失败: {e}")
        return []

def process_single_video(video_id, title="Unknown", channel_url=None):
    print(f"\n🎬 正在处理: {title} ({video_id})...")
    try:
        # === 适配 1.2.4 最新版字幕库的写法 ===
        api = YouTubeTranscriptApi()
        transcript_list = api.list(video_id)
        
        try:
            # 优先寻找官方或人工提供的中英文字幕
            t_obj = transcript_list.find_transcript(['zh-Hans', 'zh-Hant', 'en'])
        except:
            # 如果没有，则退而求其次抓取自动生成的英文字幕
            t_obj = transcript_list.find_generated_transcript(['en'])
            
        transcript = t_obj.fetch()
        full_text = " ".join([t['text'] if isinstance(t, dict) else getattr(t, 'text', '') for t in transcript])
        # ==================================
        
        chunk_size = 600
        chunks = [full_text[i:i+chunk_size] for i in range(0, len(full_text), chunk_size)]
        print(f"✅ 字幕解析成功, 切片数量: {len(chunks)}")

        points = []
        for i, chunk in enumerate(chunks):
            vector = get_embedding(chunk)
            point_id = str(uuid.uuid5(uuid.NAMESPACE_DNS, f"{video_id}_{i}"))
            payload = {"video_id": video_id, "content": chunk, "title": title}
            if channel_url:
                payload["channel_url"] = channel_url
            points.append(PointStruct(
                id=point_id,
                vector=vector,
                payload=payload,
            ))
        
        qdrant_client.upsert(collection_name=COLLECTION_NAME, points=points)
        print(f"🚀 已存入腾讯云 Qdrant！")
    except Exception as e:
        print(f"❌ 视频处理失败 {video_id}: {e}")

def main():
    if not qdrant_client.collection_exists(COLLECTION_NAME):
        qdrant_client.create_collection(
            collection_name=COLLECTION_NAME,
            vectors_config=VectorParams(size=1024, distance=Distance.COSINE),
        )

    for channel in TARGET_CHANNELS:
        videos = get_channel_videos(channel, VIDEOS_PER_CHANNEL)
        for v in videos:
            process_single_video(v["id"], v["title"], channel_url=channel)

if __name__ == "__main__":
    main()
