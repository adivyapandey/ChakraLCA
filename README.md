# CHAKRA LCA

    pip install -r backend/requirements.txt
    uvicorn backend.main:app --port 8000      # from the ChakraLCA folder
    # open http://127.0.0.1:8000/  (the backend also serves frontend/)

Production: change the single `API_BASE_URL` line at the top of `frontend/app.js`.
Frontend can also be served alone (`python -m http.server` in frontend/); it falls back to
`frontend/ChakraMasterData.json` and its built-in engine if the API is unreachable.
