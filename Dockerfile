# 1. Use Python 3.9 as the base image
FROM python:3.9-slim

# 2. Set the working directory inside the container
WORKDIR /app

# 3. Copy all files from your laptop to the container
COPY . .

# 4. Install dependencies
RUN pip install --default-timeout=1000 fastapi uvicorn groq pypdf python-multipart

# 5. The command to run when the container startsor
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]

