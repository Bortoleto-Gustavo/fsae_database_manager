FROM python:3.12-slim
WORKDIR /srv
ENV PYTHONUNBUFFERED=1
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
COPY db ./db
ENV DATABASE_URL=postgresql://postgres:postgres@db:5432/equipe_fsae
EXPOSE 8000
# Um único worker: as sessões de transação (conexões A/B) vivem na memória do processo.
CMD ["gunicorn", "-w", "1", "--threads", "16", "--timeout", "300", "-b", "0.0.0.0:8000", "app.main:app"]
