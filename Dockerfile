FROM python:3.12-slim
WORKDIR /app
COPY app.py pipeline.py fixtures-2026.json results.py valuations.py forecasts.py ./
USER 65534
CMD ["python", "-u", "app.py"]
