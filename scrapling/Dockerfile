# Optionaler MA-Abrufer für KRAKE (nur nötig mit KRAKE_MA_TRANSPORT=scrapling)
FROM python:3.13-slim
RUN pip install --no-cache-dir "scrapling[fetchers]==0.5.2"
WORKDIR /app
COPY dienst.py .
USER nobody
EXPOSE 3100
CMD ["python", "-u", "dienst.py"]
