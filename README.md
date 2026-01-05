# 🤖 AI Technical Interviewer

An automated interview agent that conducts real-time technical screening. It parses resumes, generates context-aware coding questions, and evaluates candidate responses using LLMs.

## 🚀 Key Features
* **Resume Parsing:** Extracts skills and experience to tailor questions.
* **Contextual Follow-up:** The AI challenges candidates based on their previous answers.
* **Real-time Evaluation:** Provides instant feedback on technical accuracy.

## 🛠️ Tech Stack
* **Backend:** Python, FastAPI
* **AI/LLM:** OpenAI API (GPT-4) / Gemini
* **Tools:** LangChain, Pydantic

## ⚙️ How to Run
1. Clone the repo
2. Install dependencies: `pip install -r requirements.txt`
3. Add your API Key in `.env`
4. Run server: `uvicorn main:app --reload`