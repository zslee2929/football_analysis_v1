FROM python:3.12-slim
WORKDIR /app
COPY app.py pipeline.py ./
USER 65534
CMD ["python", "-u", "app.py"]
