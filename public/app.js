const CLIENT_ID = 'C001';
const API_BASE = 'http://localhost:3001/api';

let state = {
    client: null,
    modelFunds: [],
    holdings: [],
    rebalanceData: null
};

// Initial Load
document.addEventListener('DOMContentLoaded', async () => {
    await init();
    setupNavigation();
});

async function init() {
    try {
        const [modelRes, holdingsRes, clientsRes] = await Promise.all([
            fetch(`${API_BASE}/model-funds`),
            fetch(`${API_BASE}/client-holdings/${CLIENT_ID}`),
            fetch(`${API_BASE}/clients`)
        ]);

        state.modelFunds = await modelRes.json();
        state.holdings = await holdingsRes.json();
        
        const clients = await clientsRes.json();
        state.client = clients.find(c => c.client_id === CLIENT_ID);

        calculateRebalance();
        renderDashboard();
        renderHoldings();
        renderEditPlan();
        
        // Update UI
        document.getElementById('user-name').textContent = state.client.client_name;
    } catch (err) {
        showToast('Error loading data: ' + err.message, 'danger');
    }
}

function calculateRebalance() {
    const totalValue = state.holdings.reduce((sum, h) => sum + h.current_value, 0);
    
    // Create a map of holdings for easy access
    const holdingsMap = {};
    state.holdings.forEach(h => {
        holdingsMap[h.fund_id] = h;
    });

    const items = [];
    let totalToBuy = 0;
    let totalToSell = 0;

    // Process Model Funds
    state.modelFunds.forEach(mf => {
        const holding = holdingsMap[mf.fund_id];
        const currentValue = holding ? holding.current_value : 0;
        const currentPct = (currentValue / totalValue) * 100;
        const targetPct = mf.allocation_pct;
        const drift = targetPct - currentPct;
        const amount = (drift / 100) * totalValue;

        let action = 'REVIEW';
        if (amount > 0) {
            action = 'BUY';
            totalToBuy += amount;
        } else if (amount < 0) {
            action = 'SELL';
            totalToSell += Math.abs(amount);
        } else {
            action = 'NONE';
        }

        items.push({
            fund_id: mf.fund_id,
            fund_name: mf.fund_name,
            target_pct: mf.allocation_pct,
            current_pct: currentPct.toFixed(1),
            drift: drift.toFixed(1),
            action: action,
            amount: Math.abs(Math.round(amount)),
            post_rebalance_pct: mf.allocation_pct,
            is_model_fund: 1
        });
    });

    // Process non-model funds (e.g., F006)
    state.holdings.forEach(h => {
        if (!state.modelFunds.find(mf => mf.fund_id === h.fund_id)) {
            const currentPct = (h.current_value / totalValue) * 100;
            items.push({
                fund_id: h.fund_id,
                fund_name: h.fund_name,
                target_pct: 0,
                current_pct: currentPct.toFixed(1),
                drift: (0 - currentPct).toFixed(1),
                action: 'REVIEW',
                amount: h.current_value,
                post_rebalance_pct: 0,
                is_model_fund: 0
            });
        }
    });

    state.rebalanceData = {
        client_id: CLIENT_ID,
        portfolio_value: totalValue,
        total_to_buy: Math.round(totalToBuy),
        total_to_sell: Math.round(totalToSell),
        net_cash_needed: Math.round(totalToBuy - totalToSell),
        items: items
    };
}

function renderDashboard() {
    const data = state.rebalanceData;
    document.getElementById('dash-total-value').textContent = `₹ ${data.portfolio_value.toLocaleString()}`;
    document.getElementById('dash-cash-needed').textContent = `₹ ${data.net_cash_needed.toLocaleString()}`;
    document.getElementById('total-buy').textContent = `₹ ${data.total_to_buy.toLocaleString()}`;
    document.getElementById('total-sell').textContent = `₹ ${data.total_to_sell.toLocaleString()}`;

    const tbody = document.querySelector('#rebalance-table tbody');
    tbody.innerHTML = '';

    data.items.forEach(item => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${item.fund_name} ${item.is_model_fund ? '' : '<span class="status-tag status-review">NOT IN PLAN</span>'}</td>
            <td>${item.is_model_fund ? item.target_pct + '%' : '-'}</td>
            <td>${item.current_pct}%</td>
            <td>${item.drift}%</td>
            <td><span class="status-tag status-${item.action.toLowerCase()}">${item.action}</span></td>
            <td>₹ ${item.amount.toLocaleString()}</td>
        `;
        tbody.appendChild(tr);
    });
}

function renderHoldings() {
    const tbody = document.querySelector('#holdings-table tbody');
    tbody.innerHTML = '';
    const totalValue = state.rebalanceData.portfolio_value;

    state.holdings.forEach(h => {
        const isModel = state.modelFunds.find(mf => mf.fund_id === h.fund_id);
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${h.fund_id}</td>
            <td>${h.fund_name}</td>
            <td>₹ ${h.current_value.toLocaleString()}</td>
            <td><span class="status-tag ${isModel ? 'status-buy' : 'status-review'}">${isModel ? 'In Plan' : 'Needs Review'}</span></td>
        `;
        tbody.appendChild(tr);
    });
}

async function renderHistory() {
    const container = document.getElementById('history-container');
    container.innerHTML = '<p>Loading history...</p>';
    
    try {
        const res = await fetch(`${API_BASE}/rebalance-history/${CLIENT_ID}`);
        const history = await res.json();
        
        container.innerHTML = '';
        if (history.length === 0) {
            container.innerHTML = '<p>No history found.</p>';
            return;
        }

        history.forEach(session => {
            const date = new Date(session.created_at).toLocaleString();
            const div = document.createElement('div');
            div.className = 'history-card';
            div.innerHTML = `
                <div class="history-info">
                    <h4>Rebalance #${session.session_id}</h4>
                    <p>${date} | Portfolio: ₹ ${session.portfolio_value.toLocaleString()}</p>
                    <p>Net Cash: ₹ ${session.net_cash_needed.toLocaleString()}</p>
                </div>
                <div class="history-status">
                    <span class="status-tag status-buy">${session.status}</span>
                </div>
            `;
            container.appendChild(div);
        });
    } catch (err) {
        container.innerHTML = '<p>Error loading history.</p>';
    }
}

function renderEditPlan() {
    const container = document.getElementById('plan-inputs');
    container.innerHTML = '';
    
    state.modelFunds.forEach(mf => {
        const div = document.createElement('div');
        div.className = 'form-group';
        div.innerHTML = `
            <label>${mf.fund_name}</label>
            <div class="input-container">
                <input type="number" value="${mf.allocation_pct}" data-id="${mf.fund_id}" class="pct-input" min="0" max="100">
                <span>%</span>
            </div>
        `;
        container.appendChild(div);
    });

    updatePlanTotal();

    // Listen for input changes
    document.querySelectorAll('.pct-input').forEach(input => {
        input.addEventListener('input', updatePlanTotal);
    });
}

function updatePlanTotal() {
    const inputs = document.querySelectorAll('.pct-input');
    let total = 0;
    inputs.forEach(i => total += parseInt(i.value || 0));
    
    const totalEl = document.getElementById('total-target-pct');
    totalEl.textContent = `${total}%`;
    
    const saveBtn = document.getElementById('save-plan-btn');
    if (total === 100) {
        totalEl.style.color = '#22c55e';
        saveBtn.disabled = false;
    } else {
        totalEl.style.color = '#ef4444';
        saveBtn.disabled = true;
    }
}

// Event Handlers
document.getElementById('save-rebalance').addEventListener('click', async () => {
    try {
        const res = await fetch(`${API_BASE}/rebalance`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(state.rebalanceData)
        });
        const result = await res.json();
        if (result.success) {
            showToast('Rebalancing plan saved successfully!');
        }
    } catch (err) {
        showToast('Error saving: ' + err.message, 'danger');
    }
});

document.getElementById('edit-plan-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const inputs = document.querySelectorAll('.pct-input');
    const updates = Array.from(inputs).map(i => ({
        fund_id: i.dataset.id,
        allocation_pct: parseInt(i.value)
    }));

    try {
        const res = await fetch(`${API_BASE}/model-funds`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(updates)
        });
        const result = await res.json();
        if (result.success) {
            showToast('Plan updated and saved to database!');
            await init(); // Refresh state
            switchScreen('dashboard');
        }
    } catch (err) {
        showToast('Error updating plan: ' + err.message, 'danger');
    }
});

function setupNavigation() {
    document.querySelectorAll('.nav-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const screenId = btn.dataset.screen;
            switchScreen(screenId);
        });
    });
}

function switchScreen(screenId) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    document.getElementById(`screen-${screenId}`).classList.add('active');
    
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    document.querySelector(`[data-screen="${screenId}"]`).classList.add('active');

    if (screenId === 'history') renderHistory();
}

function showToast(message, type = 'success') {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.style.borderLeft = `4px solid ${type === 'success' ? '#22c55e' : '#ef4444'}`;
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 3000);
}
