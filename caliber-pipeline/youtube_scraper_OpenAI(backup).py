import os
from youtube_transcript_api import YouTubeTranscriptApi
from langchain_text_splitters import RecursiveCharacterTextSplitter
from openai import OpenAI
from qdrant_client import QdrantClient
from qdrant_client.http.models import Distance, VectorParams, PointStruct

# 1. 填入你的 OpenAI API Key
os.environ["OPENAI_API_KEY"] = "OPENAI_API_KEY_REMOVED"
openai_client = OpenAI()

# 2. 核心修改：连接你跑到海外 Hostinger 上的数据库！
# 请把下面的 IP 替换为你真实的 Hostinger VPS 公网 IP
qdrant_client = QdrantClient("http://187.77.7.137:6333")
COLLECTION_NAME = "caliber_youtube_knowledge"

if not qdrant_client.collection_exists(COLLECTION_NAME):
    qdrant_client.create_collection(
        collection_name=COLLECTION_NAME,
        vectors_config=VectorParams(size=1536, distance=Distance.COSINE),
    )

def get_embedding(text):
    response = openai_client.embeddings.create(
        input=text,
        model="text-embedding-3-small"
    )
    return response.data[0].embedding

def process_and_store_video(video_id):
    print(f"🎬 开始处理视频: {video_id}")
    
    # 1. 必须先实例化 API（新版的强制要求）
    ytt_api = YouTubeTranscriptApi()
    
    # 2. 获取对象后，使用 .to_raw_data() 将其打回原形（变成我们熟悉的字典列表）
    transcript_data = ytt_api.fetch(video_id, languages=['en']).to_raw_data()
    
    # 3. 现在 item 是标准的字典了，['text'] 绝对畅通无阻！
    full_text = "".join([item['text'].replace('\n', ' ') + " " for item in transcript_data])
    
    text_splitter = RecursiveCharacterTextSplitter(chunk_size=500, chunk_overlap=50)
    chunks = text_splitter.split_text(full_text)
    print(f"✅ 切片完成，共 {len(chunks)} 块知识。正在进行向量化并跨海入库...")
    
    points = []
    for i, chunk in enumerate(chunks):
        vector = get_embedding(chunk)
        points.append(
            PointStruct(
                id=i + 1, 
                vector=vector,
                payload={
                    "video_id": video_id,
                    "content": chunk,
                    "source": f"https://youtube.com/watch?v={video_id}"
                }
            )
        )
    
    qdrant_client.upsert(
        collection_name=COLLECTION_NAME,
        points=points
    )
    print(f"🎉 成功！战术知识已永久写入 Hostinger Qdrant 仓库！")

if __name__ == "__main__":
    # 使用 Ben Johns 的真实教学视频 ID 测试
    process_and_store_video("pt3HWfs7YCs") 

