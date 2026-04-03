const express = require('express');
const mysql = require('mysql2');
const cors = require('cors');
const bcrypt = require('bcrypt'); // Pour le hachage des mots de passe
const multer = require('multer'); // Pour l'upload d'images/vidéos
const path = require('path');
require('dotenv').config();

const app = express();
const saltRounds = 10; // Niveau de sécurité du hachage

app.use(cors());
app.use(express.json());

// --- CONFIGURATION DE L'UPLOAD (MULTER) ---
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, 'uploads/'); // Dossier où seront stockés les fichiers
  },
  filename: (req, file, cb) => {
    // On génère un nom unique : Date du jour + nom d'origine
    cb(null, Date.now() + path.extname(file.originalname));
  }
});
const upload = multer({ storage: storage });

// Rendre le dossier 'uploads' accessible via une URL (ex: http://localhost:5000/uploads/...)
app.use('/uploads', express.static('uploads'));

// --- CONNEXION BDD ---
const db = mysql.createConnection({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME
});

db.connect((err) => {
    if (err) console.error('Erreur SQL :', err);
    else console.log('Connecté à MySQL Safe World ! 🛡️');
});

app.post('/api/register', async (req, res) => {
    // On récupère "birthDate" (ou le nom que tu as mis dans ton Front)
    const { pseudo, email, password, birthDate } = req.body; 
    
    try {
        const hashedPassword = await bcrypt.hash(password, saltRounds);
        
        // 📍 ICI : On remplace "age" par "date_naissance"
        const sql = "INSERT INTO users (pseudo, email, password, date_naissance) VALUES (?, ?, ?, ?)";
        
        db.query(sql, [pseudo, email, hashedPassword, birthDate], (err, result) => {
            if (err) {
                console.error(err);
                return res.status(500).json({ message: "Erreur lors de l'inscription" });
            }
            res.status(201).json({ id: result.insertId, message: "Utilisateur créé ! 🌿" });
        });
    } catch (error) {
        res.status(500).json({ message: "Erreur de hachage" });
    }
});

// --- ROUTE : LOGIN (VÉRIFICATION DU HASH) ---
app.post('/api/login', (req, res) => {
    const { email, password } = req.body;

    // 1. On cherche l'utilisateur par son email
    const sql = "SELECT * FROM users WHERE email = ?";
    db.query(sql, [email], async (err, result) => {
        if (err) return res.status(500).json({ message: "Erreur SQL" });
        
        // 2. Si l'utilisateur n'existe pas
        if (result.length === 0) {
            return res.status(401).json({ message: "Utilisateur non trouvé" });
        }

        const user = result[0];

        // 3. On compare le mot de passe tapé avec le hash de la BDD
        const isMatch = await bcrypt.compare(password, user.password);

        if (isMatch) {
          // Succès ! On renvoie les infos (sans le mot de passe !)
          res.json({ 
            message: "Connexion réussie ! 👋", 
            user: { id: user.id, pseudo: user.pseudo, age: user.age } 
          });
        } else {
          // Échec !
          res.status(401).json({ message: "Mot de passe incorrect" });
        }
    });
});

// --- ROUTE : RÉCUPÉRER LES POSTS (AVEC LES PSEUDOS) ---
app.get('/api/posts', (req, res) => {
    // On demande à MySQL de fusionner la table posts et la table users
    // en faisant correspondre l'id de l'utilisateur
    const sql = `
        SELECT 
            posts.*, 
            users.pseudo AS author 
        FROM posts 
        JOIN users ON posts.user_id = users.id 
        ORDER BY posts.created_at DESC
    `;

    db.query(sql, (err, result) => {
        if (err) {
            console.error("Erreur SQL Jointure :", err);
            return res.status(500).send(err);
        }
        // Maintenant, chaque post aura une propriété .author (ex: "Elo")
        res.json(result);
    });
});

// --- ROUTE : AJOUTER UN POST ---
// On place le middleware upload.single('media') ICI
app.post('/api/posts', upload.single('media'), (req, res) => {
    
    // Si Multer a bien fait son travail, req.body n'est plus undefined
    if (!req.body) {
        return res.status(400).json({ message: "Le corps de la requête est vide" });
    }

    const { user_id, content, mood } = req.body;
    
    // On vérifie si un fichier est présent
    const media_url = req.file ? `/uploads/${req.file.filename}` : ""; 
    
    const sql = "INSERT INTO posts (user_id, content, mood, media_url) VALUES (?, ?, ?, ?)";
    
    db.query(sql, [user_id || 1, content, mood, media_url], (err, result) => {
        if (err) {
            console.error("Erreur SQL détaillée :", err);
            return res.status(500).send(err);
        }
        res.status(201).json({ 
            id: result.insertId, 
            user_id, content, mood, media_url, 
            created_at: new Date() 
        });
    });
});

// --- ROUTE : SUPPRIMER UN POST ---
app.delete('/api/posts/:id', (req, res) => {
    const postId = req.params.id;
    const sql = "DELETE FROM posts WHERE id = ?";

    db.query(sql, [postId], (err, result) => {
        if (err) {
            console.error("Erreur suppression SQL :", err);
            return res.status(500).send(err);
        }
        res.json({ message: "Post supprimé avec succès ! 🗑️" });
    });
});

// --- RÉCUPÉRER LES COMMENTAIRES D'UN POST ---
app.get('/api/posts/:postId/comments', (req, res) => {
    const postId = req.params.postId;
    // On fait une jointure pour avoir le pseudo de celui qui a commenté
    const sql = `
        SELECT comments.*, users.pseudo AS author 
        FROM comments 
        JOIN users ON comments.user_id = users.id 
        WHERE post_id = ? 
        ORDER BY created_at ASC`;
    
    db.query(sql, [postId], (err, result) => {
        if (err) {
            console.error(err);
            return res.status(500).send(err);
        }
        res.json(result);
    });
});

// --- AJOUTER UN COMMENTAIRE ---
app.post('/api/comments', (req, res) => {
    const { post_id, user_id, content } = req.body;
    const sql = "INSERT INTO comments (post_id, user_id, content) VALUES (?, ?, ?)";
    
    db.query(sql, [post_id, user_id || 1, content], (err, result) => {
        if (err) {
            console.error(err);
            return res.status(500).send(err);
        }
        res.status(201).json({ id: result.insertId, post_id, user_id, content });
    });
});

// --- RÉCUPÉRER LA CONVERSATION ENTRE DEUX UTILISATEURS ---
app.get('/api/messages/:userId/:contactId', (req, res) => {
    const { userId, contactId } = req.params;
    const sql = `
        SELECT * FROM messages 
        WHERE (sender_id = ? AND receiver_id = ?) 
        OR (sender_id = ? AND receiver_id = ?) 
        ORDER BY created_at ASC`;

    db.query(sql, [userId, contactId, contactId, userId], (err, result) => {
        if (err) return res.status(500).send(err);
        res.json(result);
    });
});

// --- ENVOYER UN MESSAGE ---
app.post('/api/messages', (req, res) => {
    const { sender_id, receiver_id, content } = req.body;
    const sql = "INSERT INTO messages (sender_id, receiver_id, content) VALUES (?, ?, ?)";
    
    db.query(sql, [sender_id, receiver_id, content], (err, result) => {
        if (err) return res.status(500).send(err);
        res.status(201).json({ id: result.insertId, ...req.body, created_at: new Date() });
    });
});

// --- RÉCUPÉRER LES CONTACTS (FILTRÉS SELON L'ÂGE) ---
app.get('/api/users/:currentId', (req, res) => {
    const currentId = req.params.currentId;

    // 1. On vérifie d'abord l'âge de l'utilisateur qui demande la liste
    const sqlAge = "SELECT age FROM users WHERE id = ?";
    
    db.query(sqlAge, [currentId], (err, userResult) => {
        if (err || userResult.length === 0) return res.status(500).send("Utilisateur non trouvé");

        const age = userResult[0].age;

        if (age < 15) {
            // 🛡️ MODE ENFANT : On ne récupère QUE les proches validés par les parents
            // On suppose que tu as créé une table 'proches' avec enfant_id et proche_id
            const sqlProches = `
                SELECT users.id, users.pseudo 
                FROM proches 
                JOIN users ON proches.proche_id = users.id 
                WHERE proches.enfant_id = ?`;
            
            db.query(sqlProches, [currentId], (err, result) => {
                if (err) return res.status(500).send(err);
                res.json(result);
            });
        } else {
            // 🚀 MODE ADO/ADULTE : On peut parler à tout le monde (sauf soi-même)
            const sqlAll = "SELECT id, pseudo FROM users WHERE id != ?";
            db.query(sqlAll, [currentId], (err, result) => {
                if (err) return res.status(500).send(err);
                res.json(result);
            });
        }
    });
});

// --- AJOUTER UN PROCHE À LA WHITELIST D'UN ENFANT ---
app.post('/api/proches/add', (req, res) => {
    const { enfant_id, proche_pseudo } = req.body;

    // 1. On cherche d'abord l'ID de la personne via son pseudo
    const sqlFindUser = "SELECT id FROM users WHERE pseudo = ?";
    
    db.query(sqlFindUser, [proche_pseudo], (err, result) => {
        if (err) return res.status(500).send(err);
        if (result.length === 0) return res.status(404).json({ message: "Utilisateur non trouvé" });

        const proche_id = result[0].id;

        // 2. On vérifie si le lien existe déjà pour éviter les doublons
        const sqlCheck = "SELECT * FROM proches WHERE enfant_id = ? AND proche_id = ?";
        db.query(sqlCheck, [enfant_id, proche_id], (err, existing) => {
            if (existing.length > 0) return res.status(400).json({ message: "Déjà dans la liste !" });

            // 3. On insère dans la table proches
            const sqlInsert = "INSERT INTO proches (enfant_id, proche_id) VALUES (?, ?)";
            db.query(sqlInsert, [enfant_id, proche_id], (err) => {
                if (err) return res.status(500).send(err);
                res.status(201).json({ message: "Proche ajouté avec succès ! ✅" });
            });
        });
    });
});

// --- RÉCUPÉRER LA LISTE DES PROCHES D'UN ENFANT ---
app.get('/api/proches/:enfantId', (req, res) => {
    const sql = `
        SELECT proches.id AS link_id, users.id AS user_id, users.pseudo 
        FROM proches 
        JOIN users ON proches.proche_id = users.id 
        WHERE proches.enfant_id = ?`;
    
    db.query(sql, [req.params.enfantId], (err, result) => {
        if (err) return res.status(500).send(err);
        res.json(result);
    });
});

// --- SUPPRIMER UN PROCHE DE LA WHITELIST ---
app.delete('/api/proches/:linkId', (req, res) => {
    const sql = "DELETE FROM proches WHERE id = ?";
    db.query(sql, [req.params.linkId], (err) => {
        if (err) return res.status(500).send(err);
        res.json({ message: "Accès retiré ! 🗑️" });
    });
});

// --- RÉCUPÉRER LES INFOS D'UN PROFIL ---
app.get('/api/users/profile/:userId', (req, res) => {
    const { userId } = req.params;
    
    // On récupère bien les colonnes qui existent en BDD
    const sql = "SELECT id, pseudo, bio, avatar_url, date_naissance FROM users WHERE id = ?";
    
    db.query(sql, [userId], (err, result) => {
        if (err) {
            console.error("❌ Erreur SQL :", err);
            return res.status(500).json({ error: "Erreur serveur" });
        }
        
        if (result.length === 0) {
            // Si l'utilisateur n'existe pas, c'est ICI que le 404 peut être envoyé
            return res.status(404).json({ message: "Utilisateur non trouvé" });
        }

        res.json(result[0]);
    });
});

// --- RÉCUPÉRER LES POSTS D'UN UTILISATEUR ---
app.get('/api/posts/user/:userId', (req, res) => {
    const sql = "SELECT * FROM posts WHERE user_id = ? ORDER BY created_at DESC";
    db.query(sql, [req.params.userId], (err, result) => {
        if (err) return res.status(500).send(err);
        res.json(result);
    });
});

// --- METTRE À JOUR LE PROFIL COMPLET (PSEUDO + BIO + AVATAR) ---
// On a fusionné toutes les anciennes routes PUT en une seule version propre
app.put('/api/users/profile/:userId', upload.single('avatar'), (req, res) => {
    const { userId } = req.params;
    const { pseudo, bio } = req.body;
    const avatar_url = req.file ? `/uploads/${req.file.filename}` : null;

    if (avatar_url) {
        // Si on change la photo
        const sql = "UPDATE users SET pseudo = ?, bio = ?, avatar_url = ? WHERE id = ?";
        db.query(sql, [pseudo, bio, avatar_url, userId], (err) => {
            if (err) return res.status(500).json({ error: "Erreur SQL" });
            res.json({ message: "Profil et photo mis à jour ! 📸", avatar_url });
        });
    } else {
        // Si on ne change que le texte
        const sql = "UPDATE users SET pseudo = ?, bio = ? WHERE id = ?";
        db.query(sql, [pseudo, bio, userId], (err) => {
            if (err) return res.status(500).json({ error: "Erreur SQL" });
            res.json({ message: "Profil mis à jour ! ✨" });
        });
    }
});

// --- RECHERCHER DES UTILISATEURS PAR PSEUDO (Amélioré) ---
app.get('/api/users/search/:query', (req, res) => {
    const { query } = req.params;
    
    // On utilise LOWER pour ignorer les majuscules
    // On peut aussi ajouter un filtre pour ne pas se trouver soi-même si besoin
    const sql = "SELECT id, pseudo, avatar_url FROM users WHERE LOWER(pseudo) LIKE LOWER(?)";
    
    db.query(sql, [`%${query}%`], (err, result) => {
        if (err) {
            console.error("❌ Erreur recherche SQL:", err);
            return res.status(500).json({ error: "Erreur lors de la recherche" });
        }
        console.log(`🔍 Recherche pour "${query}" : ${result.length} résultats`);
        res.json(result);
    });
});

// --- RÉCUPÉRER LA CONVERSATION ---
app.get('/api/messages/:userId/:contactId', (req, res) => {
    const { userId, contactId } = req.params;
    const sql = `
        SELECT * FROM messages 
        WHERE (sender_id = ? AND receiver_id = ?) 
        OR (sender_id = ? AND receiver_id = ?) 
        ORDER BY created_at ASC`;

    db.query(sql, [userId, contactId, contactId, userId], (err, result) => {
        if (err) return res.status(500).send(err);
        res.json(result);
    });
});

// --- ENVOYER UN MESSAGE ---
app.post('/api/messages', (req, res) => {
    const { sender_id, receiver_id, content } = req.body;
    const sql = "INSERT INTO messages (sender_id, receiver_id, content) VALUES (?, ?, ?)";
    
    db.query(sql, [sender_id, receiver_id, content], (err, result) => {
        if (err) return res.status(500).send(err);
        res.status(201).json({ id: result.insertId, ...req.body, created_at: new Date() });
    });
});

// --- AJOUTER UN AMI ---
app.post('/api/friends/add', (req, res) => {
    const { userId, friendId } = req.body;
    // On insère le lien (on le met dans les deux sens ou on trie par ID pour l'unicité)
    const sql = "INSERT IGNORE INTO friends (user_id1, user_id2) VALUES (?, ?)";
    
    db.query(sql, [userId, friendId], (err) => {
        if (err) return res.status(500).send(err);
        res.json({ message: "Ami ajouté ! 🤝" });
    });
});

// --- RÉCUPÉRER MA LISTE D'AMIS ---
app.get('/api/friends/:userId', (req, res) => {
    const { userId } = req.params;
    
    // Cette requête va chercher dans les deux colonnes (user_id1 et user_id2)
    // Elle fait une jointure pour récupérer le pseudo et l'avatar de l'AMI
    const sql = `
        SELECT u.id, u.pseudo, u.avatar_url 
        FROM users u
        JOIN friends f ON (u.id = f.user_id1 OR u.id = f.user_id2)
        WHERE (f.user_id1 = ? OR f.user_id2 = ?) 
        AND u.id != ?`;

    db.query(sql, [userId, userId, userId], (err, result) => {
        if (err) {
            console.error("Erreur SQL Friends List:", err);
            return res.status(500).send(err);
        }
        res.json(result);
    });
});

// --- SUPPRIMER UN UTILISATEUR (RGPD) ---
app.delete('/api/users/:id', (req, res) => {
    const userId = req.params.id;
    
    // On commence par supprimer les messages et posts de l'utilisateur (clés étrangères)
    // Ou on s'assure que la BDD est en ON DELETE CASCADE
    const sql = "DELETE FROM users WHERE id = ?";

    db.query(sql, [userId], (err, result) => {
        if (err) return res.status(500).send(err);
        res.json({ message: "Compte supprimé avec succès." });
    });
});

// Lancement du serveur
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
    console.log(`Serveur en ligne sur le port ${PORT} 🚀`);
});