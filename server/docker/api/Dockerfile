FROM python:3.10-slim

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

WORKDIR /app

RUN apt-get -y update && \
    apt-get -y install curl

COPY server/api/requirements.txt ./
RUN pip install -r requirements.txt

COPY server/api/ ./
COPY client/start_sploit.py ./client_template.py
