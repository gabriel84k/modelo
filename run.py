import os
from dotenv import load_dotenv
import uvicorn

load_dotenv()


if __name__ == "__main__":
    host = os.getenv("HOST", "0.0.0.0")
    port = int(os.getenv("PORT", "8000"))
    print(f"Iniciando Vida IA 2D en http://127.0.0.1:{port} (escuchando en {host}:{port}) ...")
    uvicorn.run("backend.main:app", host=host, port=port, reload=False)
