from fastapi import FastAPI, File, UploadFile, Form
from fastapi.middleware.cors import CORSMiddleware
from groq import Groq
from pypdf import PdfReader
import io
import sqlite3
import datetime
import os
from dotenv import load_dotenv

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

load_dotenv()
# REPLACE WITH YOUR REAL API KEY
client = Groq(api_key=os.getenv("OPENAI_API_KEY")) 
DB_NAME = "interviews.db"

def init_db():
    conn = sqlite3.connect(DB_NAME)
    cursor = conn.cursor()
    # Table for History
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS interviews (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TEXT,
            resume_content TEXT,
            transcript TEXT,
            feedback TEXT
        )
    ''')
    # Table for Active Resume (Persistence)
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS resumes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TEXT,
            content TEXT
        )
    ''')
    conn.commit()
    conn.close()

init_db()

# --- GLOBAL STATE (RAM) ---
current_resume_text = "" 
conversation_history = [] 

def get_latest_resume():
    conn = sqlite3.connect(DB_NAME)
    cursor = conn.cursor()
    cursor.execute("SELECT content FROM resumes ORDER BY id DESC LIMIT 1")
    row = cursor.fetchone()
    conn.close()
    return row[0] if row else None

@app.get("/")
def home():
    return {"message": "AI Interviewer Server is Running!"}

# --- RESTORE STATE ON REFRESH ---
@app.get("/current-state")
def get_current_state():
    global current_resume_text, conversation_history
    
    # Note: We DO NOT automatically load from DB here to allow "Reset" to work properly.
    # If RAM is empty, we treat it as a new session.

    resume_uploaded = bool(current_resume_text)
    is_active = len(conversation_history) > 0
    
    last_question = "Hello! Please upload your resume to start."
    if is_active:
        for msg in reversed(conversation_history):
            if "Interviewer Question:" in msg:
                last_question = msg.replace("Interviewer Question: ", "")
                break
    elif resume_uploaded:
        last_question = "Resume loaded. Click 'Record' to start."

    return {
        "resume_uploaded": resume_uploaded,
        "is_active": is_active,
        "last_question": last_question
    }

# --- RESET SESSION (New Interview) ---
@app.post("/reset")
def reset_session():
    global conversation_history, current_resume_text
    conversation_history = [] 
    current_resume_text = "" # Wipe resume to force new upload
    return {"message": "Session reset"}

@app.get("/admin/history")
def get_all_history():
    conn = sqlite3.connect(DB_NAME)
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM interviews ORDER BY id DESC")
    rows = cursor.fetchall()
    conn.close()
    
    data = []
    for row in rows:
        data.append({
            "id": row[0],
            "timestamp": row[1],
            "transcript": row[3], 
            "feedback": row[4]
        })
    return {"total_interviews": len(data), "data": data}

@app.post("/upload-resume")
async def upload_resume(file: UploadFile = File(...)):
    global current_resume_text, conversation_history
    try:
        content = await file.read()
        reader = PdfReader(io.BytesIO(content))
        text = ""
        for page in reader.pages:
            text += page.extract_text()
        
        current_resume_text = text
        
        # Save to DB
        conn = sqlite3.connect(DB_NAME)
        cursor = conn.cursor()
        cursor.execute("INSERT INTO resumes (timestamp, content) VALUES (?, ?)", 
                       (str(datetime.datetime.now()), text))
        conn.commit()
        conn.close()
        
        conversation_history = [] 
        return {"message": "Resume saved!"}
    except Exception as e:
        return {"error": str(e)}

@app.post("/generate-question")
async def generate_question(user_answer: str = Form(...)):
    global current_resume_text, conversation_history
    
    if not current_resume_text:
        return {"question": "Error: No resume found."}

    conversation_history.append(f"Candidate Answer: {user_answer}")

    # AUTO-END LOGIC (5 Questions = 10 items in history)
    if len(conversation_history) >= 10:
        return {"question": "END_INTERVIEW"}

    system_prompt = f"""
    You are a technical interviewer. 
    Resume: {current_resume_text[:2000]}
    History: {conversation_history[-5:]}
    Answer: "{user_answer}"
    
    TASK: Acknowledge answer + Ask NEXT technical question.
    """
    
    try:
        chat_completion = client.chat.completions.create(
            messages=[{"role": "system", "content": system_prompt}, {"role": "user", "content": "Proceed."}],
            model="llama-3.1-8b-instant",
        )
        new_question = chat_completion.choices[0].message.content
        conversation_history.append(f"Interviewer Question: {new_question}")
        return {"question": new_question}
    except Exception as e:
        return {"error": str(e)}

@app.post("/end-interview")
async def end_interview():
    global conversation_history, current_resume_text
    
    # Hard check for empty interviews
    if len(conversation_history) < 3:
        feedback = "Interview terminated early. Candidate provided only an introduction."
        conn = sqlite3.connect(DB_NAME)
        cursor = conn.cursor()
        cursor.execute(
            "INSERT INTO interviews (timestamp, resume_content, transcript, feedback) VALUES (?, ?, ?, ?)",
            (str(datetime.datetime.now()), current_resume_text, str(conversation_history), feedback)
        )
        conn.commit()
        conn.close()
        conversation_history = [] 
        return {
            "feedback": "Score: 0/100\nResult: FAIL\nFeedback: You only provided an introduction. You must answer technical questions to be graded."
        }

    full_transcript = "\n".join(conversation_history)
    
    system_prompt = f"""
    You are a Senior Hiring Manager. Review this transcript:
    {full_transcript}
    
    GRADING RULES:
    1. Score based on technical depth.
    2. Be strict.
    
    Format:
    Score: [X]/100
    Result: [PASS/FAIL]
    Feedback: [1-2 Sentences]
    """
    
    try:
        chat_completion = client.chat.completions.create(
            messages=[{"role": "system", "content": system_prompt}],
            model="llama-3.1-8b-instant",
        )
        feedback = chat_completion.choices[0].message.content
        
        conn = sqlite3.connect(DB_NAME)
        cursor = conn.cursor()
        cursor.execute(
            "INSERT INTO interviews (timestamp, resume_content, transcript, feedback) VALUES (?, ?, ?, ?)",
            (str(datetime.datetime.now()), current_resume_text, str(conversation_history), feedback)
        )
        conn.commit()
        conn.close()
        
        conversation_history = [] 
        return {"feedback": feedback}
    except Exception as e:
        return {"error": str(e)}