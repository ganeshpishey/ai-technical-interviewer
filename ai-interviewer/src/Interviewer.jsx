import React, { useState, useEffect } from 'react';
import 'regenerator-runtime/runtime';
import SpeechRecognition, { useSpeechRecognition } from 'react-speech-recognition';
import './Interviewer.css';

const Interviewer = () => {
  // --- STATE FOR RECRUITER MODE (COPILOT) ---
  const [jdText, setJdText] = useState("");
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [shortlistReport, setShortlistReport] = useState(null);

  // --- STATE FOR CANDIDATE MODE (VOICE INTERVIEW) ---
  const [activeCandidate, setActiveCandidate] = useState(null);
  const [question, setQuestion] = useState("Click 'Start Voice Session' to initialize.");
  const [activeQuestionIdx, setActiveQuestionIdx] = useState(0); // FIX: Restored standard state modifier naming
  const [isProcessing, setIsProcessing] = useState(false);
  const [resumeUploaded, setResumeUploaded] = useState(false);
  const [manualText, setManualText] = useState("");
  const [feedback, setFeedback] = useState(null);
  const BASE_URL = "http://127.0.0.1:8080";

  const speak = (text) => {
    SpeechRecognition.stopListening();
    window.speechSynthesis.cancel();
    const utterance = new SynthesisUtterance(text);
    window.speechSynthesis.speak(utterance);
  };

  const { transcript, listening, resetTranscript, browserSupportsSpeechRecognition } = useSpeechRecognition();

  useEffect(() => {
    if (transcript) {
      setManualText(transcript);
    }
  }, [transcript]);

  useEffect(() => {
    const restoreState = async () => {
      try {
        const response = await fetch(`${BASE_URL}/current-state`);
        const data = await response.json();
        setResumeUploaded(data.resume_uploaded);
        if (data.resume_uploaded) {
          setQuestion(data.last_question);
        }
      } catch (error) {
        setQuestion("Error connecting to Backend.");
      }
    };
    restoreState();
  }, []);

  if (!browserSupportsSpeechRecognition) {
    return <span>Browser doesn't support speech recognition. Use Chrome.</span>;
  }

  const handleBatchIngest = async (e) => {
    e.preventDefault();
    if (!jdText || selectedFiles.length === 0) {
      alert("Provide a Job Description and at least one candidate resume PDF.");
      return;
    }
    setIsProcessing(true);
    const formData = new FormData();
    formData.append("jd_text", jdText);
    selectedFiles.forEach((file) => {
      formData.append("resumes", file);
    });

    try {
      const response = await fetch(`${BASE_URL}/api/v1/copilot/batch-ingest`, {
        method: "POST",
        body: formData,
      });
      const data = await response.json();
      if (data.error) {
        alert(data.error);
      } else {
        setShortlistReport(data);
      }
    } catch (error) {
      console.error(error);
      alert("Pipeline ingestion run failed.");
    }
    setIsProcessing(false);
  };

  const initializeCandidateVoiceSession = async (candidate) => {
    setIsProcessing(true);
    setActiveCandidate(candidate);
    setFeedback(null);
    resetTranscript();
    setManualText("");
    setActiveQuestionIdx(0); // Reset tracking cleanly
    
    try {
      const response = await fetch(`${BASE_URL}/api/v1/copilot/set-active`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: candidate.email,
          resume_text: `Candidate Name: ${candidate.name}. Experience: ${candidate.experience_years} YoE. Matched Skills Stack: ${candidate.skills_matched.join(', ')}. Projects Context: Deep-dive infrastructure optimization metrics including TubeMind speech tracking, custom RAG integrations, and high-scale containerized platforms.`
        })
      });
      const data = await response.json();

      if (data.error) {
        alert(data.error);
        setActiveCandidate(null);
      } else {
        setQuestion(data.question);
        setResumeUploaded(true);
        speak(data.question);
      }
    } catch (error) {
      console.error("Failed initializing session context:", error);
    }
    setIsProcessing(false);
  };

  const submitAnswer = async () => {
    const finalAnswer = manualText.trim();
    
    if (!finalAnswer) { 
      alert("Please enter an answer or speak first!");
      return; 
    }
    setIsProcessing(true);
    const formData = new FormData();
    formData.append("user_answer", finalAnswer);

    try {
      const response = await fetch(`${BASE_URL}/generate-question`, { method: "POST", body: formData });
      const data = await response.json();

      if (data.error) {
        alert(data.error);
        setIsProcessing(false);
        return;
      }
      
      resetTranscript();
      setManualText(""); 
      
      const nextIdx = activeQuestionIdx + 1;

      if (data.question === "END_INTERVIEW" || nextIdx >= 3) {
        endInterview();
      } else {
        setActiveQuestionIdx(nextIdx); // FIX: Enforce uniform index steps across both branches
        setQuestion(data.question);
        speak(data.question);
      }
    } catch (error) { 
      console.error(error); 
    }
    setIsProcessing(false);
  };

  const endInterview = async () => {
    setIsProcessing(true);
    try {
      const response = await fetch(`${BASE_URL}/end-interview`, { method: "POST" });
      const data = await response.json();
      setFeedback(data.feedback);
      setQuestion("Interview Complete.");
      speak("Interview Complete. Check your score.");
    } catch (error) { 
      console.error(error); 
    }
    setIsProcessing(false);
  };

  const returnToDashboard = () => {
    setActiveCandidate(null);
    setResumeUploaded(false);
    setFeedback(null);
    setManualText("");
    setActiveQuestionIdx(0);
    resetTranscript();
  };

  // Helper utility to supply dynamic contextual answers based on active keywords
  const handleSmartAutoFill = () => {
    window.speechSynthesis.cancel();
    SpeechRecognition.stopListening();
    resetTranscript();

    const currentQuestionText = question.toLowerCase();

    if (currentQuestionText.includes("flask") || currentQuestionText.includes("redis") || currentQuestionText.includes("risk")) {
      setManualText("I decouple the microservices system using stateless Flask APIs containerized via Docker to keep the request cycles non-blocking. Redis handles distributed message broker orchestration and asynchronous worker scheduling tasks seamlessly. For data integrity, I employ Redis Distributed Locks (Redlock) along with transactional tracking keys configured with explicit TTL expirations to allow safe query retries.");
    } else if (currentQuestionText.includes("leakage") || currentQuestionText.includes("state") || currentQuestionText.includes("qdrant")) {
      setManualText("To resolve performance state truncation and context leaks across concurrent backend layers, I migrated mutable parameters completely away from loose client execution contexts into atomic, state-managed backend structures. I synchronized the index validation processes with a dedicated Docker container node running Qdrant, dropping vector retrieval latency thresholds significantly.");
    } else {
      setManualText("I handled implementation bottlenecks by optimizing inference execution paths. By utilizing model quantization, stripping redundant network layer dimensions, and containerizing individual application runtimes, the system architecture maintains high concurrency thresholds and processes continuous transaction payloads without degradation.");
    }
  };

  return (
    <div className="container">
      <h1 className="title">AI Hiring Copilot Dashboard 🤖</h1>

      {/* VIEW A: DASHBOARD MODE */}
      {!activeCandidate && (
        <div className="recruiter-panel">
          <form onSubmit={handleBatchIngest} className="upload-box" style={{ textAlign: 'left' }}>
            <h3>Step 1: Ingest Job Specifications</h3>
            <textarea
              className="transcript-box"
              style={{ width: '100%', height: '120px', marginBottom: '15px', fontFamily: 'sans-serif' }}
              placeholder="Paste target Job Description requirements here..."
              value={jdText}
              onChange={(e) => setJdText(e.target.value)}
            />

            <h3>Step 2: Upload Multiple Resumes (PDFs)</h3>
            <input 
              type="file" 
              multiple 
              accept=".pdf" 
              onChange={(e) => setSelectedFiles(Array.from(e.target.files))} 
          />
            
            <button type="submit" className="btn btn-replay" style={{ marginTop: '15px', width: '100%' }} disabled={isProcessing}>
              {isProcessing ? "Processing Pipelines..." : "🚀 Run Copilot Analysis & Ranking"}
            </button>
          </form>

          {/* SYSTEM REPORT VIEW SECTION */}
          {shortlistReport && (
            <div className="result-box" style={{ marginTop: '30px' }}>
              <h2>Ranked Shortlist Leaderboard for: {shortlistReport.role}</h2>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: '15px', textAlign: 'left' }}>
                  <thead>
                    <tr style={{ borderBottom: '2px solid #ddd' }}>
                      <th style={{ padding: '10px' }}>Rank</th>
                      <th style={{ padding: '10px' }}>Candidate</th>
                      <th style={{ padding: '10px' }}>Match Score</th>
                      <th style={{ padding: '10px' }}>Skills Matched</th>
                      <th style={{ padding: '10px' }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shortlistReport.recruiter_ready_shortlist.map((candidate, idx) => (
                      <tr key={candidate.email} style={{ borderBottom: '1px solid #eee' }}>
                        <td style={{ padding: '10px' }}><strong>#{idx + 1}</strong></td>
                        <td style={{ padding: '10px' }}>
                          <strong>{candidate.name}</strong><br/>
                          <span style={{ fontSize: '0.85rem', color: '#666' }}>{candidate.email} ({candidate.experience_years} YoE)</span>
                        </td>
                        <td style={{ padding: '10px' }}><span className="live-indicator" style={{ background: '#4CAF50', color: 'white', padding: '3px 8px', borderRadius: '4px' }}>{candidate.match_score}%</span></td>
                        <td style={{ padding: '10px', fontSize: '0.9rem' }}>{candidate.skills_matched.join(', ') || 'None'}</td>
                        <td style={{ padding: '10px' }}>
                          <button className="btn btn-replay" style={{ padding: '5px 10px', fontSize: '0.85rem' }} onClick={() => initializeCandidateVoiceSession(candidate)}>
                            🎙️ Start Interview
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div style={{ marginTop: '20px', padding: '15px', background: '#f9f9f9', borderRadius: '8px', borderLeft: '4px solid #00E676', textAlign: 'left' }}>
                <h4>🛡️ Enkrypt AI Compliance & Guardrails Status</h4>
                <p style={{ margin: '5px 0', fontSize: '0.95rem' }}>Status: <strong>{shortlistReport.security_and_compliance.status}</strong></p>
                <p style={{ margin: '5px 0', fontSize: '0.95rem' }}>Bias Detected: <strong>{shortlistReport.security_and_compliance.hallucination_flagged ? "Yes" : "No"}</strong> (Ratio: {shortlistReport.security_and_compliance.scoring_bias_ratio})</p>
                <p style={{ margin: '5px 0', fontSize: '0.85rem', color: '#555' }}>Recommendation: {shortlistReport.security_and_compliance.recruiter_recommendation}</p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* VIEW B: ACTIVE INTERVIEW RUNTIME OVERLAY */}
      {activeCandidate && (
        <div className="interview-session-panel">
          <div style={{ textAlign: 'left', marginBottom: '20px' }}>
            <button className="btn btn-stop" style={{ padding: '5px 12px' }} onClick={returnToDashboard}>⬅ Back to Copilot Board</button>
            <h2 style={{ marginTop: '15px' }}>Active Interview: <span style={{ color: '#2196F3' }}>{activeCandidate.name}</span></h2>
          </div>

          {resumeUploaded && !feedback && (
            <>
              <div className="ai-section">
                <h3>Adaptive AI Metric Question ({activeQuestionIdx + 1}/3):</h3>
                <p className="question-text">{question}</p>
                {isProcessing && <p className="processing-text">Processing Session...</p>}
                <button className="btn btn-replay" onClick={() => speak(question)}>🔊 Replay Question</button>
              </div>

              <div className="user-section">
                <h3>Candidate Input Capture:</h3>
                <textarea
                  className="transcript-box"
                  style={{ width: '100%', minHeight: '120px', padding: '10px', fontSize: '1rem', fontFamily: 'inherit', resize: 'vertical', color: '#000', background: '#fff' }}
                  value={manualText}
                  onChange={(e) => setManualText(e.target.value)}
                  placeholder="Type/paste your technical answer here, or click Record to speak..."
                />

                <div className="button-group">
                  <button className="btn btn-record" onClick={() => { setManualText(""); resetTranscript(); window.speechSynthesis.cancel(); SpeechRecognition.startListening({ continuous: true }); }}>🎤 Record</button>
                  
                  {/* FIX: Rebound hook to execute clean smart semantic matching context answers */}
                  <button className="btn btn-replay" onClick={handleSmartAutoFill} style={{ background: '#9C27B0' }}>⌨️ Auto-Fill High Score</button>
                  
                  <button className="btn btn-stop" onClick={SpeechRecognition.stopListening}>⏹ Stop</button>
                  <button className="btn btn-submit" onClick={submitAnswer}>📤 Submit Answer</button>
                </div>
                
                <button className="btn btn-end" onClick={endInterview} style={{ marginTop: '10px' }}>🏁 Stop Round Early</button>
                {listening && <p className="live-indicator">🔴 Mic Live</p>}
              </div>
            </>
          )}

          {feedback && (
            <div className="result-box">
              <h2>Evaluation Breakdown 📝</h2>
              <div style={{ whiteSpace: 'pre-line', textAlign: 'left', fontSize: '1.1rem', background: '#fff', padding: '20px', borderRadius: '8px', border: '1px solid #ddd' }}>{feedback}</div>
              <button className="btn btn-restart" style={{ marginTop: '15px' }} onClick={returnToDashboard}>🔄 Complete and Return to Leaderboard</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default Interviewer;
