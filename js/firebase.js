import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";


const firebaseConfig = {
  apiKey: "AIzaSyDyxrQetFF7uSlT0cainTdVNL9MUK08KEc",
  authDomain: "tooteewho.firebaseapp.com",
  projectId: "tooteewho",
  storageBucket: "tooteewho.firebasestorage.app",
  messagingSenderId: "604550756091",
  appId: "1:604550756091:web:057dc9de7802e37259a25e",
  measurementId: "G-FENLT9GTST"
};


const app = initializeApp(firebaseConfig);

const db = getFirestore(app);
const auth = getAuth(app);


export { db, auth };