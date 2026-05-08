import os
import os
# 强行告诉 Python：访问阿里云时绝对不要走代理！
os.environ["NO_PROXY"] = "dashscope.aliyuncs.com,187.77.7.137" 
import json
from youtube_transcript_api import YouTubeTranscriptApi
from langchain_text_splitters import RecursiveCharacterTextSplitter
from openai import OpenAI
from qdrant_client import QdrantClient
from qdrant_client.http.models import Distance, VectorParams, PointStruct

# ==================== 配置区 ====================
# 1. 阿里云百炼 (DashScope) 配置
# 请在阿里云控制台获取 API Key
os.environ["DASHSCOPE_API_KEY"] = "OPENAI_API_KEY_REMOVED"

client = OpenAI(
    api_key=os.getenv("DASHSCOPE_API_KEY"),
    base_url="https://dashscope.aliyuncs.com/compatible-mode/v1", # 阿里云 OpenAI 兼容接口
)

# 2. Hostinger Qdrant 配置
# 请将下面的 IP 替换为你真实的 Hostinger VPS 公网 IP
qdrant_client = QdrantClient("http://187.77.7.137:6333", timeout=60)

# 3. 集合名称（建议加 v3 标识，因为维度变更为 1024）
COLLECTION_NAME = "caliber_youtube_knowledge_v3"

# 4. 创建或确认集合（阿里云 text-embedding-v3 维度为 1024）
if not qdrant_client.collection_exists(COLLECTION_NAME):
    qdrant_client.create_collection(
        collection_name=COLLECTION_NAME,
        vectors_config=VectorParams(size=1024, distance=Distance.COSINE),
    )
# ===============================================

def get_embedding(text):
    """调用阿里云百炼 Embedding 模型将文字向量化"""
    response = client.embeddings.create(
        input=text,
        model="text-embedding-v3" # 阿里云目前最强、性价比最高的向量模型
    )
    return response.data[0].embedding

def process_and_store_video(video_id):
    print(f"🎬 开始处理视频: {video_id}")
    
    try:
        # 1. 抓取与格式化字幕 (兼容新版 API)
        ytt_api = YouTubeTranscriptApi()
        # 优先抓取英文，如果找不到可以自行修改列表增加 'zh-Hans'
        transcript_data = ytt_api.fetch(video_id, languages=['en']).to_raw_data()
        
        full_text = "".join([item['text'].replace('\n', ' ') + " " for item in transcript_data])
        
        # 2. 知识切片 (每块 500 字，保留 50 字重叠以维持语义连贯)
        text_splitter = RecursiveCharacterTextSplitter(
            chunk_size=500, 
            chunk_overlap=50,
            separators=["\n\n", "\n", ". ", " ", ""]
        )
        chunks = text_splitter.split_text(full_text)
        print(f"✅ 切片完成，共 {len(chunks)} 块知识。正在进行向量化并跨海入库...")
        
        # 3. 批量转化向量并入库
        points = []
        for i, chunk in enumerate(chunks):
            print(f"⏳ 正在请求阿里云计算第 {i+1}/{len(chunks)} 块知识的向量...")
            vector = get_embedding(chunk)
            points.append(
                PointStruct(
                    id=i + 1, 
                    vector=vector,
                    payload={
                        "video_id": video_id,
                        "content": chunk,
                        "source": f"https://youtube.com/watch?v={video_id}",
                        "metadata": "Aliyun-V3-Embedding"
                    }
                )
            )
        
        print("🚀 向量化全部完成！准备跨海连接 Hostinger 数据库...")
        # 写入 Hostinger Qdrant 数据库
        qdrant_client.upsert(
            collection_name=COLLECTION_NAME,
            points=points
        )
        print(f"🎉 成功！{len(chunks)} 条战术知识已写入 Hostinger Qdrant 仓库！(V3集合）")

    except Exception as e:
        print(f"❌ 运行中出现错误: {e}")

if __name__ == "__main__":
    # 使用 Ben Johns 的真实教学视频 ID 测试（你可以连续运行多个 ID）
    target_videos = ["pt3HWfs7YCs"] 
    
    for vid in target_videos:
        process_and_store_video(vid)
