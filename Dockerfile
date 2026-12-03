FROM python:3.12-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY backend ./backend
COPY frontend ./frontend
COPY run.py ./run.py

RUN mkdir -p /app/data /app/proposals /app/logs /app/world_plugins

ENV HOST=0.0.0.0
ENV PORT=8000
ENV STATE_FILE=/app/data/world_state.json
ENV ERROR_LOG_FILE=/app/logs/errors.jsonl

EXPOSE 8000

CMD ["python", "run.py"]
