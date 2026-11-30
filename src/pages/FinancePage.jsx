import { useEffect, useMemo, useState } from 'react';
import { useLifeData } from '../state/useLifeData.js';
import { useApp } from '../state/AppState.jsx';
import AppIcon from '../components/AppIcon.jsx';
import EmptyState from '../components/EmptyState.jsx';
import Modal from '../components/Modal.jsx';
import { addDays, isoToday } from '../lib/date.js';
import { categorySpend, monthlyTotals, totalBalance, budgetProgress } from '../lib/finance.js';
import { invoiceDashboard } from '../lib/invoices.js';
import { currencyInfo, formatMinor, parseMinor, subMinor, addMinor } from '../lib/money.js';
import { toCsv, downloadCsv } from '../lib/money.js';
import { addInterval, recurringOccurrences } from '../lib/finance.js';

const TABS = [
	{ id: 'overview', label: 'Overview', icon: 'finance' },
	{ id: 'transactions', label: 'Transactions', icon: 'arrow' },
	{ id: 'accounts', label: 'Accounts', icon: 'wallet' },
	{ id: 'budgets', label: 'Budgets', icon: 'filter' },
	{ id: 'recurring', label: 'Recurring', icon: 'refresh' },
	{ id: 'savings', label: 'Savings', icon: 'pin' },
	{ id: 'reports', label: 'Reports', icon: 'chart' },
];

function blankTransaction() {
	return {
		accountId: '',
		type: 'expense',
		amountMinor: 50000,
		currency: 'NPR',
		category: 'Other',
		date: isoToday(),
		description: '',
		toAccountId: '',
		transferGroupId: '',
		recurringId: '',
		tags: [],
	};
}

function blankAccount() {
	return {
		name: '',
		type: 'checking',
		currency: 'NPR',
		openingBalanceMinor: 0,
		color: '#7c3aed',
		note: '',
	};
}

export default function FinancePage() {
	const { life, refresh } = useApp();
	const { data, loading } = useLifeData();
	const [tab, setTab] = useState('overview');
	const [editing, setEditing] = useState(null);
	const [editingAccount, setEditingAccount] = useState(null);
	const [form, setForm] = useState(blankTransaction());
	const [accountForm, setAccountForm] = useState(blankAccount());
	const [saving, setSaving] = useState(false);

	const currency = data.accounts.find((account) => true)?.currency ?? data.transactions[0]?.currency ?? 'NPR';
	const month = isoToday().slice(0, 7);
	const totals = monthlyTotals(data.transactions, month);
	const balances = data.accounts.filter((account) => !account.archivedAt).map((account) => ({
		account,
		balance: accountBalanceLocal(account, data.transactions),
	}));
	const spend = categorySpend(data.transactions, month);
	const budgets = budgetProgress(data.budgets, data.transactions, month);

	useEffect(() => {
		const handler = () => {
			setForm(blankTransaction());
			setEditing('new');
		};
		window.addEventListener('life:new-transaction', handler);
		return () => window.removeEventListener('life:new-transaction', handler);
	}, []);

	const switchTab = (next) => {
		setTab(next);
		setSearchParamsSafe(next);
	};

	function setSearchParamsSafe(next) {
		if (typeof window === 'undefined') return;
		window.dispatchEvent(new CustomEvent('finance:navigate-tab', { detail: { tab: next } }));
	}

	const saveTransaction = async () => {
		if (!form.accountId) {
			alert('Please select an account');
			return;
		}
		if (!form.amountMinor && !form.description) return;
		setSaving(true);
		try {
			const saved = await life.upsertTransaction({
				...form,
				id: editing === 'new' ? undefined : editing,
			});
			setEditing(null);
			refresh();
			return saved;
		} finally {
			setSaving(false);
		}
	};

	const generateRecurring = async (rule) => {
		const occurrences = recurringOccurrences(rule, rule.startDate, isoToday()).filter(
			(occurrence) => !data.transactions.some((tx) => tx.recurringId === rule.id && tx.date === occurrence.date),
		);
		if (occurrences.length === 0) return;
		for (const occurrence of occurrences) {
			await life.upsertTransaction({
				accountId: occurrence.accountId,
				type: occurrence.type,
				amountMinor: occurrence.amountMinor,
				currency: occurrence.currency,
				category: occurrence.category,
				date: occurrence.date,
				description: occurrence.description,
				toAccountId: occurrence.toAccountId ?? '',
				transferGroupId: occurrence.transferGroupId ?? '',
				recurringId: occurrence.recurringId,
			});
		}
		await life.upsertRecurringTransaction({ ...rule, nextDate: addInterval(rule.startDate, rule.frequency, rule.interval) });
		refresh();
	};

	if (loading) return <div className="pageContent"><div className="emptyPanelState">Loading finances…</div></div>;

	return (
		<div className="pageContent">
			<div className="sectionHeader">
				<div>
					<div className="panelEyebrow">Money</div>
					<h1 className="pageTitle">Finance</h1>
					<p className="subtle">Accounts, cashflow and budgets — all in नेपाली रु. by default.</p>
				</div>
				<button className="btn primary" type="button" onClick={() => { setForm(blankTransaction()); setEditing('new'); }}>
					<AppIcon name="plus" size={15} /> New transaction
				</button>
			</div>

			<div className="viewTabs tabsWrap">
				{TABS.map((item) => (
					<button key={item.id} className={`viewTab ${tab === item.id ? 'isActive' : ''}`} type="button" onClick={() => switchTab(item.id)}>
						<AppIcon name={item.icon} size={14} /> {item.label}
					</button>
				))}
			</div>

			{tab === 'overview' && (
				<div className="stack">
					<div className="kpiGrid">
						<div className="kpi card">
							<span className="label">Total balance</span>
							<span className="value">{formatMinor(totalBalance(data.accounts, data.transactions), currency)}</span>
						</div>
						<div className="kpi card">
							<span className="label">Income · {month}</span>
							<span className="value successText">{formatMinor(totals.incomeMinor, currency)}</span>
						</div>
						<div className="kpi card">
							<span className="label">Expenses · {month}</span>
							<span className="value dangerText">{formatMinor(totals.expenseMinor, currency)}</span>
						</div>
						<div className="kpi card">
							<span className="label">Net · {month}</span>
							<span className={`value ${totals.netMinor >= 0 ? 'successText' : 'dangerText'}`}>{formatMinor(totals.netMinor, currency)}</span>
						</div>
				 </div>

					<div className="grid two">
						<div className="card premiumPanel">
							<div className="premiumPanelHeader">
								<h3 className="premiumPanelTitle">Spending by category</h3>
								<span className="badge">{currencyInfo(currency).label}</span>
							</div>
							<div className="list">
							{spend.slice(0, 6).map((row, index) => {
									const percent = totals.expenseMinor > 0 ? Math.round((row.amountMinor / totals.expenseMinor) * 100) : 0;
									return (
										<div className="spendRow" key={`${row.category}-${index}`}>
											<div className="row between">
												<span className="label">{row.category}</span>
												<span className="value">{formatMinor(row.amountMinor, currency)}</span>
											</div>
											<div className="sectionProgress"><div className="sectionProgressFill" style={{ width: `${Math.min(100, percent)}%` }} /></div>
										</div>
									);
								})}
								{spend.length === 0 && <div className="emptyPanelState">No spending recorded this month.</div>}
							</div>
						</div>

						<div className="card premiumPanel">
							<div className="premiumPanelHeader"><h3 className="premiumPanelTitle">Finance Insights</h3></div>
							<div className="list">
								{spend.length > 0 ? (
									<>
										<div className="spendRow">
											<div className="subtle">Biggest expense category</div>
											<div className="row between">
												<strong style={{ fontSize: 18 }}>{spend[0].category}</strong>
												<span className="dangerText">{formatMinor(spend[0].amountMinor, currency)}</span>
											</div>
										</div>
										<div className="spendRow mt-md">
											<div className="subtle">Suggestion</div>
											<p className="mt-xs">
												{spend[0].amountMinor > totals.incomeMinor * 0.3 
													? `Your ${spend[0].category} spending is over 30% of your income. Consider cutting back here.`
													: `Keep tracking! Your spending is well distributed across categories.`}
											</p>
										</div>
									</>
								) : (
									<div className="emptyPanelState">Add transactions to see insights.</div>
								)}
							</div>
						</div>
					</div>

					<div className="card premiumPanel">
						<div className="premiumPanelHeader"><h3 className="premiumPanelTitle">Budgets this month</h3></div>
						<div className="grid three gap-md">
							{budgets.map((budget, index) => (
								<div className="budgetCard" key={`${budget.id ?? budget.category}-${index}`}>
									<div className="row between mb-xs">
										<span className="label">{budget.category}</span>
										<span className={`value ${budget.percent > 100 ? 'dangerText' : ''}`}>{budget.percent}%</span>
									</div>
									<div className="sectionProgress"><div className="sectionProgressFill" style={{ width: `${Math.min(100, budget.percent)}%`, background: budget.percent > 100 ? 'var(--danger)' : 'var(--brand)' }} /></div>
									<div className="row between mt-xs subtle" style={{ fontSize: 11 }}>
										<span>{formatMinor(budget.spentMinor, currency)}</span>
										<span>of {formatMinor(budget.amountMinor, currency)}</span>
									</div>
								</div>
							))}
						</div>
						{budgets.length === 0 && <div className="emptyPanelState">No budgets yet — create one to keep spending visible.</div>}
					</div>
				</div>
			)}

			{tab === 'transactions' && (
				<div className="stack">
					<div className="card">
						<div className="premiumPanelHeader">
							<h3 className="premiumPanelTitle">Transactions · {month}</h3>
							<button className="btn btn-sm" type="button" onClick={() => downloadCsv(`transactions-${month}.csv`, [
							['Date', 'Type', 'Category', 'Description', 'Amount (minor)', 'Currency'],
							...data.transactions
								.filter((tx) => String(tx.date ?? '').startsWith(month))
								.map((tx) => [tx.date, tx.type, tx.category, tx.description, String(tx.amountMinor), tx.currency]),
						])}>CSV export</button>
						</div>
						<div className="list">
								{[...data.transactions].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')).slice(0, 30).map((tx, index) => (
									<div className="transactionRow" key={`${tx.id ?? tx.date}-${index}`}>
									<span className={`transactionIcon ${tx.type}`}><AppIcon name={tx.type === 'income' ? 'finance' : 'arrow'} size={15} /></span>
									<div className="flex-1 min-w-0">
										<div className="itemName">{tx.description || tx.category}</div>
										<div className="subtle" style={{ fontSize: 11 }}>{tx.category} · {tx.date}</div>
									</div>
									<span className={`value ${tx.type === 'income' ? 'successText' : 'dangerText'}`}>
									{tx.type === 'income' ? '+' : '−'}{formatMinor(tx.amountMinor, tx.currency)}
									</span>
									<button className="iconBtn ghostIcon" type="button" title="Delete transaction" onClick={() => removeTransaction(tx)}><AppIcon name="trash" size={14} /></button>
								</div>
							))}
							{data.transactions.length === 0 && <div className="emptyPanelState">No transactions yet.</div>}
						</div>
					</div>
				</div>
			)}

			{tab === 'accounts' && (
				<div className="stack">
					<div className="row">
						<button className="btn primary" type="button" onClick={() => { setAccountForm(blankAccount()); setEditingAccount('new'); }}>
							<AppIcon name="plus" size={15} /> New account
						</button>
					</div>
					<div className="grid two">
							{data.accounts.map((account, index) => (
								<div className="card premiumPanel" key={`${account.id ?? account.name}-${index}`}>
								<div className="premiumPanelHeader">
									<h3 className="premiumPanelTitle">{account.name}</h3>
									<span className="badge">{account.type}</span>
								</div>
								<div className="value" style={{ fontSize: '1.6rem' }}>{formatMinor(accountBalanceLocal(account, data.transactions), account.currency)}</div>
								<p className="subtle">{currencyInfo(account.currency).label} · opened with {formatMinor(account.openingBalanceMinor, account.currency)}</p>
								<div className="row gap-sm mt-md">
									<button className="btn btn-sm ghost" type="button" onClick={() => { setAccountForm({ ...account }); setEditingAccount(account.id); }}>Edit</button>
									<button className="btn btn-sm ghost dangerText" type="button" onClick={() => removeAccount(account)}>Delete</button>
								</div>
							</div>
						))}
						{data.accounts.length === 0 && <div className="emptyPanelState">No accounts yet — create one to start tracking money.</div>}
					</div>
				</div>
			)}

			{tab === 'budgets' && (
				<div className="list">
						{data.budgets.map((budget, index) => (
							<div className="card premiumPanel" key={`${budget.id ?? budget.category}-${index}`}>
							<div className="premiumPanelHeader">
								<h3 className="premiumPanelTitle">{budget.category}</h3>
								<span className="badge">{budget.period}</span>
							</div>
							<div className="row between">
								<span>{formatMinor(budgets.find((item) => item.id === budget.id)?.spentMinor ?? 0, currency)} spent</span>
								<span className="value">of {formatMinor(budget.amountMinor, budget.currency)}</span>
							</div>
							<div className="sectionProgress"><div className="sectionProgressFill" style={{ width: `${Math.min(100, budgets.find((item) => item.id === budget.id)?.percent ?? 0)}%` }} /></div>
						</div>
					))}
				</div>
			)}

			{tab === 'recurring' && (
				<div className="list">
						{data.recurringTransactions.map((rule, index) => (
							<div className="card premiumPanel" key={`${rule.id ?? rule.description}-${index}`}>
							<div className="premiumPanelHeader">
								<h3 className="premiumPanelTitle">{rule.description || `${rule.category} (recurring)`}</h3>
								<span className="badge">{rule.frequency}</span>
							</div>
							<div className="row gap-sm flex-wrap">
								<button className="btn btn-sm" type="button" onClick={() => generateRecurring(rule)} disabled={!rule.active}>
									<AppIcon name="refresh" size={13} /> Generate due
								</button>
								<button className="btn btn-sm ghost" type="button" onClick={() => {
									setForm({ accountId: rule.accountId, type: rule.type, amountMinor: rule.amountMinor, currency: rule.currency, category: rule.category, date: isoToday(), description: rule.description, toAccountId: rule.toAccountId ?? '', transferGroupId: rule.transferGroupId ?? '', recurringId: rule.id });
									setEditing('new');
								}}>Edit</button>
							</div>
						</div>
					))}
				 </div>
			)}

			{tab === 'savings' && (
				<div className="grid two">
						{data.savingsGoals.map((goal, index) => {
						const percent = goal.targetMinor > 0 ? Math.round((goal.currentMinor / goal.targetMinor) * 100) : 0;
						return (
								<div className="card premiumPanel" key={`${goal.id ?? goal.name}-${index}`}>
								<div className="premiumPanelHeader">
									<h3 className="premiumPanelTitle">{goal.name}</h3>
									<span className="badge">{percent}%</span>
								</div>
								<div className="sectionProgress"><div className="sectionProgressFill" style={{ width: `${Math.min(100, percent)}%` }} /></div>
								<div className="row between mt-md">
									<span className="value">{formatMinor(goal.currentMinor, goal.currency)}</span>
									<span className="subtle">of {formatMinor(goal.targetMinor, goal.currency)}</span>
								</div>
								<div className="row gap-sm mt-md">
									<button className="btn btn-sm" type="button" onClick={async () => {
										await life.upsertSavingsGoal({ ...goal, currentMinor: addMinor(goal.currentMinor, goal.contributionMinor ?? 0) });
										refresh();
									}}>Contribute</button>
								</div>
							</div>
						);
					})}
				</div>
			)}

			{tab === 'reports' && (
				<div className="card premiumPanel">
					<div className="premiumPanelHeader"><h3 className="premiumPanelTitle">Cashflow report</h3></div>
					<p className="subtle">This month: income {formatMinor(totals.incomeMinor, currency)} · expenses {formatMinor(totals.expenseMinor, currency)} · net {formatMinor(totals.netMinor, currency)}</p>
					<p className="subtle">Open invoices outstanding: {formatMinor(invoiceDashboard(data.invoices, data.invoicePayments).due, currency)}</p>
				</div>
			)}
			{editingAccount && (
				<Modal
					title={editingAccount === 'new' ? 'New Account' : 'Edit Account'}
					onClose={() => setEditingAccount(null)}
					actions={
						<>
							<button className="btn primary" onClick={saveAccount}>
								Save
							</button>
							<button className="btn ghost" onClick={() => setEditingAccount(null)}>
								Cancel
							</button>
						</>
					}
				>
					<div className="row gap-sm">
						<div className="col-12">
							<label className="subtle">Name</label>
							<input
								className="input"
								type="text"
								value={accountForm.name}
								onChange={(e) => setAccountForm({ ...accountForm, name: e.target.value })}
								placeholder="e.g. Checking"
								required
							/>
						</div>
						<div className="col-6">
							<label className="subtle">Type</label>
							<select
								className="input"
								value={accountForm.type}
								onChange={(e) => setAccountForm({ ...accountForm, type: e.target.value })}
							>
								<option value="checking">Checking</option>
								<option value="savings">Savings</option>
								<option value="cash">Cash</option>
								<option value="credit">Credit</option>
							</select>
						</div>
						<div className="col-6">
							<label className="subtle">Currency</label>
							<select
								className="input"
								value={accountForm.currency}
								onChange={(e) => setAccountForm({ ...accountForm, currency: e.target.value })}
							>
								<option value="NPR">NPR (Nepali Rupee)</option>
								<option value="USD">USD</option>
								<option value="EUR">EUR</option>
							</select>
						</div>
						<div className="col-12">
							<label className="subtle">Opening Balance</label>
							<input
								className="input"
								type="number"
								value={accountForm.openingBalanceMinor ?? ''}
								onChange={(e) =>
									setAccountForm({
										...accountForm,
										openingBalanceMinor:
											e.target.value === '' ? 0 : Number(e.target.value),
									})
								}
								placeholder="0"
							/>
							<span className="subtle">(minor units - e.g. 100 = NPR 1.00)</span>
						</div>
						<div className="col-12">
							<label className="subtle">Note</label>
							<input
								className="input"
								type="text"
								value={accountForm.note ?? ''}
								onChange={(e) => setAccountForm({ ...accountForm, note: e.target.value })}
								placeholder="Optional note..."
							/>
						</div>
					</div>
				</Modal>
			)}

			{editing && (
				<Modal
					title={editing === 'new' ? 'New Transaction' : 'Edit Transaction'}
					onClose={() => setEditing(null)}
					actions={
						<>
							<button className="btn primary" onClick={saveTransaction} disabled={saving}>
								{saving ? 'Saving...' : 'Save'}
							</button>
							<button className="btn ghost" onClick={() => setEditing(null)}>
								Cancel
							</button>
						</>
					}
				>
					<div className="row gap-sm">
						<div className="col-12">
							<label className="subtle">Account</label>
							<select
								className="input"
								value={form.accountId}
								onChange={(e) => setForm({ ...form, accountId: e.target.value })}
								required
							>
								<option value="">Select Account</option>
								{data.accounts.map(acc => (
									<option key={acc.id} value={acc.id}>{acc.name} ({acc.currency})</option>
								))}
							</select>
						</div>
						<div className="col-6">
							<label className="subtle">Type</label>
							<select
								className="input"
								value={form.type}
								onChange={(e) => setForm({ ...form, type: e.target.value })}
							>
								<option value="expense">Expense</option>
								<option value="income">Income</option>
								<option value="transfer">Transfer</option>
							</select>
						</div>
						<div className="col-6">
							<label className="subtle">Category</label>
							<select
								className="input"
								value={form.category}
								onChange={(e) => setForm({ ...form, category: e.target.value })}
							>
								<option value="Other">Other</option>
								<option value="Food">Food</option>
								<option value="Rent">Rent</option>
								<option value="Salary">Salary</option>
								<option value="Entertainment">Entertainment</option>
								<option value="Transport">Transport</option>
								<option value="Health">Health</option>
								<option value="Shopping">Shopping</option>
							</select>
						</div>
						<div className="col-6">
							<label className="subtle">Amount (Minor)</label>
							<input
								className="input"
								type="number"
								value={form.amountMinor}
								onChange={(e) => setForm({ ...form, amountMinor: Number(e.target.value) })}
								placeholder="50000"
							/>
							<span className="subtle">100 = 1.00 unit</span>
						</div>
						<div className="col-6">
							<label className="subtle">Date</label>
							<input
								className="input"
								type="date"
								value={form.date}
								onChange={(e) => setForm({ ...form, date: e.target.value })}
							/>
						</div>
						<div className="col-12">
							<label className="subtle">Description</label>
							<input
								className="input"
								type="text"
								value={form.description}
								onChange={(e) => setForm({ ...form, description: e.target.value })}
								placeholder="e.g. Weekly Groceries"
							/>
						</div>
						{form.type === 'transfer' && (
							<div className="col-12">
								<label className="subtle">To Account</label>
								<select
									className="input"
									value={form.toAccountId}
									onChange={(e) => setForm({ ...form, toAccountId: e.target.value })}
								>
									<option value="">Select Target Account</option>
									{data.accounts.filter(a => a.id !== form.accountId).map(acc => (
										<option key={acc.id} value={acc.id}>{acc.name} ({acc.currency})</option>
									))}
								</select>
							</div>
						)}
					</div>
				</Modal>
			)}
		</div>
	);
}

function accountBalanceLocal(account, transactions) {
	const opening = Number(account?.openingBalanceMinor) || 0;
	return transactions
		.filter((tx) => tx.accountId === account?.id)
		.reduce((balance, tx) => {
			if (tx.type === 'income') return addMinor(balance, tx.amountMinor);
			if (tx.type === 'expense') return subMinor(balance, tx.amountMinor);
			if (tx.type === 'transfer') {
				if (tx.toAccountId === account?.id) return addMinor(balance, tx.amountMinor);
				return subMinor(balance, tx.amountMinor);
			}
			return balance;
		}, opening);
}
