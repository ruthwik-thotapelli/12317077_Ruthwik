const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const path = require('path');

const app = express();
const port = 3001;

app.use(cors());
app.use(express.json());
app.use(express.static('public'));

const db = new sqlite3.Database('model_portfolio.db');

// Get all clients
app.get('/api/clients', (req, res) => {
    db.all("SELECT * FROM clients", [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// Get model funds
app.get('/api/model-funds', (req, res) => {
    db.all("SELECT * FROM model_funds", [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// Get client holdings
app.get('/api/client-holdings/:clientId', (req, res) => {
    db.all("SELECT * FROM client_holdings WHERE client_id = ?", [req.params.clientId], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// Save rebalance session
app.post('/api/rebalance', (req, res) => {
    const { client_id, portfolio_value, total_to_buy, total_to_sell, net_cash_needed, items } = req.body;
    
    db.serialize(() => {
        db.run("BEGIN TRANSACTION");
        
        const stmt = db.prepare(`INSERT INTO rebalance_sessions 
            (client_id, created_at, portfolio_value, total_to_buy, total_to_sell, net_cash_needed, status) 
            VALUES (?, datetime('now'), ?, ?, ?, ?, 'PENDING')`);
        
        stmt.run(client_id, portfolio_value, total_to_buy, total_to_sell, net_cash_needed, function(err) {
            if (err) {
                db.run("ROLLBACK");
                return res.status(500).json({ error: err.message });
            }
            
            const sessionId = this.lastID;
            const itemStmt = db.prepare(`INSERT INTO rebalance_items 
                (session_id, fund_id, fund_name, action, amount, current_pct, target_pct, post_rebalance_pct, is_model_fund) 
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
            
            items.forEach(item => {
                itemStmt.run(
                    sessionId, 
                    item.fund_id, 
                    item.fund_name, 
                    item.action, 
                    item.amount, 
                    item.current_pct, 
                    item.target_pct, 
                    item.post_rebalance_pct, 
                    item.is_model_fund
                );
            });
            
            itemStmt.finalize();
            db.run("COMMIT", (err) => {
                if (err) return res.status(500).json({ error: err.message });
                res.json({ success: true, sessionId });
            });
        });
        stmt.finalize();
    });
});

// Update model funds
app.put('/api/model-funds', (req, res) => {
    const allocations = req.body; // Array of { fund_id, allocation_pct }
    
    db.serialize(() => {
        db.run("BEGIN TRANSACTION");
        const stmt = db.prepare("UPDATE model_funds SET allocation_pct = ? WHERE fund_id = ?");
        
        allocations.forEach(alloc => {
            stmt.run(alloc.allocation_pct, alloc.fund_id);
        });
        
        stmt.finalize();
        db.run("COMMIT", (err) => {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ success: true });
        });
    });
});

// Get rebalance history
app.get('/api/rebalance-history/:clientId', (req, res) => {
    db.all("SELECT * FROM rebalance_sessions WHERE client_id = ? ORDER BY created_at DESC", [req.params.clientId], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.listen(port, () => {
    console.log(`Server running at http://localhost:${port}`);
});
