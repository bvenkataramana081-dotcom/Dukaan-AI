/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { 
  Mic, 
  MicOff, 
  Square,
  Store, 
  ShoppingBag, 
  CheckCircle2, 
  XCircle, 
  Clock, 
  Sparkles, 
  Trash2, 
  ArrowRight, 
  AlertCircle, 
  Check,
  RefreshCw,
  FileText,
  History,
  ClipboardList
} from 'lucide-react';

interface OrderLineItem {
  product: string;
  quantity: number;
  unit: string;
  price: number; // total price for this quantity
}

interface OrderItem {
  id: string;
  items: OrderLineItem[];
  grandTotal: number;
  orderDate: string;
  rawText: string;
  status: 'Pending' | 'Fulfilled';
}

interface ParsedItem {
  product: string;
  quantity: number;
  unit: string;
  price: number | '';
}

export default function App() {
  const [activeTab, setActiveTab] = useState<'customer' | 'dashboard'>('customer');
  const [dashboardView, setDashboardView] = useState<'active' | 'history'>('active');
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [parsedItems, setParsedItems] = useState<ParsedItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [manualInput, setManualInput] = useState('');

  const recognitionRef = useRef<any>(null);

  // Load saved orders from localStorage on mount with migration support
  useEffect(() => {
    const saved = localStorage.getItem('dukaan_ai_orders');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        const migrated = parsed.map((o: any) => {
          if (o.product && !o.items) {
            return {
              id: o.id,
              items: [{ product: o.product, quantity: o.quantity, unit: o.unit, price: o.unitPrice || 0 }],
              grandTotal: o.grandTotal || 0,
              orderDate: o.orderDate,
              rawText: o.rawText,
              status: o.status || 'Pending'
            };
          }
          // Migrate old order items with unitPrice to price
          if (o.items) {
            o.items = o.items.map((i: any) => ({
              ...i,
              price: i.price !== undefined ? i.price : ((i.unitPrice || 0) * (i.quantity || 1))
            }));
          }
          return o;
        });
        setOrders(migrated);
      } catch (e) {
        console.error('Failed to parse saved orders', e);
      }
    }
  }, []);

  // Save orders to localStorage when updated
  useEffect(() => {
    localStorage.setItem('dukaan_ai_orders', JSON.stringify(orders));
  }, [orders]);

  // Initialize Speech Recognition
  useEffect(() => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognition) {
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.lang = 'en-US';

      recognition.onresult = (event: any) => {
        let currentTranscript = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          currentTranscript += event.results[i][0].transcript;
        }
        setTranscript(currentTranscript);
      };

      recognition.onerror = (event: any) => {
        console.error('Speech recognition error', event.error);
        if (event.error === 'not-allowed') {
          setError('Microphone permission was denied or blocked by your browser. Please click the camera/mic icon in your browser address bar to allow microphone access, or type your order below.');
        } else {
          setError(`Speech recognition error (${event.error}). You can also type your order manually below.`);
        }
        setIsListening(false);
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = recognition;
    }
  }, []);

  const handleStartRecording = () => {
    if (!recognitionRef.current) {
      setError('Speech recognition is not supported in this browser. Please type your order below.');
      return;
    }
    setError(null);
    setSuccessMessage(null);
    setParsedItems(null);
    setTranscript('');
    try {
      recognitionRef.current.start();
      setIsListening(true);
    } catch (e) {
      console.error('Failed to start speech recognition', e);
    }
  };

  const handleMuteRecording = () => {
    if (recognitionRef.current && isListening) {
      try {
        recognitionRef.current.stop();
      } catch (e) {}
      setIsListening(false);
    }
  };

  const handleStopAndProcess = () => {
    if (recognitionRef.current && isListening) {
      try {
        recognitionRef.current.stop();
      } catch (e) {}
      setIsListening(false);
    }
    if (transcript.trim()) {
      handleProcessOrderText(transcript);
    } else {
      setError('No speech recorded yet. Please speak your order or type it below.');
    }
  };

  const handleProcessOrderText = async (textToProcess: string) => {
    if (isProcessing) return; // Prevent duplicate requests
    if (!textToProcess.trim()) {
      setError('Please provide an order by speaking or typing.');
      return;
    }

    setIsProcessing(true);
    setError(null);
    setSuccessMessage(null);

    try {
      const res = await fetch('/api/parse-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: textToProcess }),
      });

      const data = await res.json();
      if (!res.ok || res.status === 429) {
        throw new Error('AI is temporarily unavailable. Please try again later.');
      }

      const itemsList = Array.isArray(data) ? data : [data];
      const formattedItems: ParsedItem[] = itemsList.map((item: any) => ({
        product: item.product || 'Unknown Product',
        quantity: typeof item.quantity === 'number' ? item.quantity : Number(item.quantity) || 1,
        unit: item.unit || 'pcs',
        price: '', // set price field to empty by default (0 or empty)
      }));

      setParsedItems(formattedItems);
    } catch (err: any) {
      console.error(err);
      setError('AI is temporarily unavailable. Please try again later.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleConfirmOrder = () => {
    if (!parsedItems || parsedItems.length === 0) return;

    // Validate prices cannot be empty, 0, or negative
    for (const item of parsedItems) {
      if (item.price === '' || item.price === undefined || isNaN(Number(item.price)) || Number(item.price) <= 0) {
        setError(`Please enter a valid price for "${item.product}". Price cannot be 0 or empty.`);
        return;
      }
    }

    const itemsWithTotals: OrderLineItem[] = parsedItems.map(item => ({
      product: item.product,
      quantity: item.quantity,
      unit: item.unit,
      price: Number(item.price), // total price for this quantity
    }));

    const grandTotal = itemsWithTotals.reduce((sum, item) => sum + item.price, 0);

    const newOrder: OrderItem = {
      id: Date.now().toString(),
      items: itemsWithTotals,
      grandTotal,
      orderDate: new Date().toLocaleString(),
      rawText: transcript || manualInput,
      status: 'Pending',
    };

    setOrders([newOrder, ...orders]);
    setSuccessMessage('Order successfully confirmed and saved!');
    setParsedItems(null);
    setTranscript('');
    setManualInput('');
    setError(null);
  };

  const handleCancelOrder = () => {
    setParsedItems(null);
    setTranscript('');
    setManualInput('');
    setError(null);
    setSuccessMessage(null);
  };

  const handleDeleteOrder = (id: string) => {
    setOrders(orders.filter(o => o.id !== id));
  };

  const handleToggleStatus = (id: string) => {
    setOrders(orders.map(o => {
      if (o.id === id) {
        return {
          ...o,
          status: o.status === 'Pending' ? 'Fulfilled' : 'Pending',
        };
      }
      return o;
    }));
  };

  const handleClearAllOrders = () => {
    if (window.confirm('Are you sure you want to clear all orders?')) {
      setOrders([]);
    }
  };

  const pendingOrders = orders.filter(o => o.status === 'Pending');
  const fulfilledOrders = orders.filter(o => o.status === 'Fulfilled');

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col font-sans">
      {/* Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-50 shadow-xs">
        <div className="max-w-5xl mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 bg-indigo-600 rounded-xl flex items-center justify-center text-white shadow-md">
              <Store className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
                Dukaan AI <span className="text-xs bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full font-medium">Voice Ordering</span>
              </h1>
              <p className="text-xs text-slate-500">Speak naturally to place orders instantly</p>
            </div>
          </div>

          <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200">
            <button
              onClick={() => setActiveTab('customer')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all flex items-center gap-2 ${
                activeTab === 'customer'
                  ? 'bg-white text-indigo-600 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Mic className="w-4 h-4" />
              Customer Voice
            </button>
            <button
              onClick={() => setActiveTab('dashboard')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all flex items-center gap-2 ${
                activeTab === 'dashboard'
                  ? 'bg-white text-indigo-600 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShoppingBag className="w-4 h-4" />
              Shopkeeper Dashboard
              <span className={`text-xs px-2 py-0.5 rounded-full font-bold transition-all ${
                orders.length > 0 
                  ? 'bg-indigo-600 text-white shadow-xs animate-pulse' 
                  : 'bg-slate-200 text-slate-600'
              }`}>
                {orders.length}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-4xl w-full mx-auto p-4 sm:p-6">
        {activeTab === 'customer' ? (
          <div className="space-y-8 py-4">
            {/* Hero / Instructions */}
            <div className="text-center space-y-2">
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                What would you like to order today?
              </h2>
              <p className="text-slate-600 max-w-md mx-auto text-sm">
                Tap the green microphone button and speak clearly in English. For example: <span className="font-semibold text-indigo-600">"Add 5 kg rice and 2 litres of milk"</span>.
              </p>
            </div>

            {/* Microphone Control Area with 3 Controls */}
            <div className="flex flex-col items-center justify-center py-6 space-y-4">
              <div className="relative flex items-center justify-center gap-6 bg-white px-8 py-5 rounded-full shadow-lg border border-slate-200">
                {isListening && (
                  <div className="absolute -inset-2 bg-emerald-500/10 rounded-full animate-ping pointer-events-none"></div>
                )}
                
                {/* 1. Mute Microphone Button */}
                <button
                  onClick={handleMuteRecording}
                  disabled={!isListening}
                  className="w-12 h-12 rounded-full bg-amber-500 hover:bg-amber-600 disabled:bg-slate-200 disabled:text-slate-400 text-white flex items-center justify-center shadow-md transition-all transform active:scale-95 cursor-pointer"
                  title="Mute / Pause Recording"
                >
                  <MicOff className="w-5 h-5" />
                </button>

                {/* 2. Green Microphone Button (Start Recording) */}
                <button
                  onClick={handleStartRecording}
                  className={`w-20 h-20 rounded-full flex items-center justify-center shadow-xl transition-all transform active:scale-95 cursor-pointer ${
                    isListening
                      ? 'bg-emerald-600 text-white shadow-emerald-300 animate-pulse'
                      : 'bg-emerald-500 hover:bg-emerald-600 text-white shadow-emerald-200 hover:scale-105'
                  }`}
                  title="Start Voice Recording"
                >
                  <Mic className="w-9 h-9" />
                </button>

                {/* 3. Square Button (Stop Recording Completely & Process) */}
                <button
                  onClick={handleStopAndProcess}
                  className="w-12 h-12 rounded-full bg-slate-900 hover:bg-slate-800 text-white flex items-center justify-center shadow-md transition-all transform active:scale-95 cursor-pointer"
                  title="Stop Recording & Process Order"
                >
                  <Square className="w-5 h-5 fill-current" />
                </button>
              </div>

              <span className="text-sm font-medium text-slate-600">
                {isListening ? (
                  <span className="text-emerald-600 font-semibold flex items-center gap-1.5 animate-pulse">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-600"></span> Listening... Speak now
                  </span>
                ) : (
                  'Tap Green Mic to record, Mute to pause, or Square to stop & process'
                )}
              </span>
            </div>

            {/* Manual Text Fallback */}
            <div className="max-w-xl mx-auto bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
              <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">
                Or type your order here
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      handleProcessOrderText(manualInput);
                    }
                  }}
                  placeholder="e.g., 3 kg sugar and 2 packets of tea"
                  className="flex-1 px-4 py-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
                />
                <button
                  onClick={() => handleProcessOrderText(manualInput)}
                  disabled={isProcessing || !manualInput.trim()}
                  className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white rounded-xl font-medium text-sm transition-all flex items-center gap-2"
                >
                  {isProcessing ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4 text-indigo-300" />}
                  Process
                </button>
              </div>
            </div>

            {/* Recognized Voice Transcript */}
            {(transcript || isListening) && (
              <div className="max-w-xl mx-auto bg-indigo-50 border border-indigo-100 p-4 rounded-2xl shadow-xs">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-indigo-700 uppercase tracking-wider flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5" /> Recognized Speech
                  </span>
                  {transcript && !isListening && (
                    <button
                      onClick={() => handleProcessOrderText(transcript)}
                      disabled={isProcessing}
                      className="text-xs bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-1 rounded-lg font-medium transition-all flex items-center gap-1"
                    >
                      {isProcessing ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                      Process with Gemini AI
                    </button>
                  )}
                </div>
                <p className="text-indigo-950 font-medium text-base italic min-h-[2rem] flex items-center">
                  {transcript ? `"${transcript}"` : '(Listening for speech...)'}
                </p>
              </div>
            )}

            {/* Loading Indicator */}
            {isProcessing && (
              <div className="max-w-xl mx-auto bg-indigo-50 border border-indigo-200 text-indigo-700 p-4 rounded-2xl flex items-center justify-center gap-3 shadow-xs animate-pulse">
                <RefreshCw className="w-5 h-5 animate-spin text-indigo-600" />
                <div className="text-sm font-semibold">AI is analyzing your order...</div>
              </div>
            )}

            {/* Error Message with Retry button */}
            {error && (
              <div className="max-w-xl mx-auto bg-rose-50 border border-rose-200 text-rose-700 p-4 rounded-2xl flex items-center justify-between shadow-xs">
                <div className="flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-rose-600" />
                  <div className="text-sm font-medium">{error}</div>
                </div>
                {(transcript || manualInput) && (
                  <button
                    onClick={() => handleProcessOrderText(transcript || manualInput)}
                    disabled={isProcessing}
                    className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-semibold shadow-xs transition-all flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isProcessing ? 'animate-spin' : ''}`} />
                    Retry
                  </button>
                )}
              </div>
            )}

            {/* Success Message */}
            {successMessage && (
              <div className="max-w-xl mx-auto bg-emerald-50 border border-emerald-200 text-emerald-800 p-4 rounded-2xl flex items-center gap-3 shadow-xs">
                <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
                <div className="text-sm font-medium">{successMessage}</div>
              </div>
            )}

            {/* Order Preview & Price Calculation Card */}
            {parsedItems && (
              <div className="max-w-xl mx-auto bg-white border-2 border-indigo-500 rounded-3xl p-6 shadow-xl space-y-6 animate-fadeIn">
                <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                  <div className="flex items-center gap-2 text-indigo-600 font-bold">
                    <Sparkles className="w-5 h-5" />
                    <span>Gemini AI Order Preview & Pricing</span>
                  </div>
                  <span className="text-xs bg-indigo-50 text-indigo-700 px-2.5 py-1 rounded-full font-semibold">
                    {parsedItems.length} product(s) extracted
                  </span>
                </div>

                <div className="space-y-4">
                  {parsedItems.map((item, index) => {
                    const itemTotal = Number(item.price) || 0;
                    return (
                      <div key={index} className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-slate-900 capitalize text-base">{item.product}</span>
                          <span className="text-xs font-semibold text-slate-600 bg-white px-2.5 py-1 rounded-lg border border-slate-200">
                            Qty: {item.quantity} {item.unit}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-4 items-center pt-2 border-t border-slate-200/60">
                          <div>
                            <label className="block text-xs font-semibold text-slate-500 mb-1">
                              Price for this quantity (₹)
                            </label>
                            <div className="relative">
                              <span className="absolute left-3 top-2.5 text-slate-400 font-medium">₹</span>
                              <input
                                type="number"
                                min="0"
                                step="0.5"
                                value={item.price}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  const updated = [...parsedItems];
                                  updated[index] = { ...item, price: val === '' ? ('' as any) : Number(val) };
                                  setParsedItems(updated);
                                }}
                                placeholder="e.g. 250"
                                className="w-full pl-7 pr-3 py-2 bg-white rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm font-semibold"
                              />
                            </div>
                          </div>

                          <div className="text-right">
                            <span className="block text-xs font-semibold text-slate-400 mb-1">Amount</span>
                            <span className="text-lg font-bold text-indigo-600">
                              ₹{itemTotal.toFixed(2)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {/* Grand Total */}
                  <div className="bg-indigo-900 text-white p-4 rounded-2xl flex items-center justify-between shadow-md">
                    <div>
                      <span className="text-xs uppercase tracking-wider text-indigo-200 font-semibold">Grand Total</span>
                      <div className="text-xs text-indigo-300">Including all products</div>
                    </div>
                    <div className="text-2xl font-extrabold text-emerald-400">
                      ₹{parsedItems.reduce((sum, i) => sum + (Number(i.price) || 0), 0).toFixed(2)}
                    </div>
                  </div>
                </div>

                <p className="text-xs text-slate-500 text-center">
                  Please enter total price for each quantity before confirming. No order is saved until you confirm.
                </p>

                <div className="flex gap-3 pt-2">
                  <button
                    onClick={handleCancelOrder}
                    className="flex-1 py-3 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-semibold transition-all flex items-center justify-center gap-2"
                  >
                    <XCircle className="w-5 h-5 text-rose-500" />
                    Cancel Order
                  </button>
                  <button
                    onClick={handleConfirmOrder}
                    className="flex-1 py-3 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-semibold shadow-lg shadow-emerald-200 transition-all flex items-center justify-center gap-2"
                  >
                    <CheckCircle2 className="w-5 h-5" />
                    Confirm & Save Order
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          /* Shopkeeper Dashboard with Persistent Order History */
          <div className="space-y-6 py-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
                  <ShoppingBag className="w-6 h-6 text-indigo-600" /> Shopkeeper Dashboard
                </h2>
                <p className="text-sm text-slate-500">Manage active orders and view archived transaction history</p>
              </div>
              <div className="flex items-center gap-3">
                {orders.length > 0 && (
                  <button
                    onClick={handleClearAllOrders}
                    className="px-4 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 text-sm font-medium rounded-xl transition-all flex items-center gap-2 border border-rose-200"
                  >
                    <Trash2 className="w-4 h-4" /> Clear All
                  </button>
                )}
              </div>
            </div>

            {/* Sub-tabs for Dashboard: Active vs History */}
            <div className="flex border-b border-slate-200">
              <button
                onClick={() => setDashboardView('active')}
                className={`py-3 px-6 font-semibold text-sm border-b-2 transition-all flex items-center gap-2 ${
                  dashboardView === 'active'
                    ? 'border-indigo-600 text-indigo-600'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                <ClipboardList className="w-4 h-4" /> Active Orders ({pendingOrders.length})
              </button>
              <button
                onClick={() => setDashboardView('history')}
                className={`py-3 px-6 font-semibold text-sm border-b-2 transition-all flex items-center gap-2 ${
                  dashboardView === 'history'
                    ? 'border-indigo-600 text-indigo-600'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                <History className="w-4 h-4" /> Order History / Archive ({fulfilledOrders.length})
              </button>
            </div>

            {dashboardView === 'active' ? (
              pendingOrders.length === 0 ? (
                <div className="text-center py-16 bg-white rounded-3xl border border-slate-200 shadow-xs p-8">
                  <div className="w-16 h-16 bg-slate-100 text-slate-400 rounded-full flex items-center justify-center mx-auto mb-4">
                    <ClipboardList className="w-8 h-8" />
                  </div>
                  <h3 className="text-lg font-bold text-slate-800 mb-1">No Active Orders</h3>
                  <p className="text-sm text-slate-500 max-w-sm mx-auto mb-6">
                    Customer voice orders awaiting fulfillment will appear here.
                  </p>
                  <button
                    onClick={() => setActiveTab('customer')}
                    className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-semibold shadow-md transition-all inline-flex items-center gap-2"
                  >
                    <Mic className="w-4 h-4" /> Place Voice Order
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {pendingOrders.map((order) => (
                    <div
                      key={order.id}
                      className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs hover:shadow-md transition-all flex flex-col justify-between space-y-4"
                    >
                      <div className="flex items-start justify-between">
                        <div className="space-y-1">
                          <span className="text-xs font-semibold text-indigo-600 bg-indigo-50 px-2.5 py-0.5 rounded-full">
                            Order #{order.id.slice(-6)}
                          </span>
                          <div className="flex items-center gap-2 mt-2">
                            <button
                              onClick={() => handleToggleStatus(order.id)}
                              className="text-xs px-3 py-1 rounded-full font-bold transition-all cursor-pointer bg-amber-100 text-amber-800 hover:bg-amber-200"
                              title="Click to mark as fulfilled"
                            >
                              {order.status}
                            </button>
                          </div>
                        </div>
                        <div className="text-right">
                          <span className="text-xs text-slate-400 block">Grand Total</span>
                          <span className="text-lg font-bold text-emerald-600">₹{order.grandTotal.toFixed(2)}</span>
                        </div>
                      </div>

                      {/* Line Items Table/List */}
                      <div className="bg-slate-50 rounded-xl p-3 border border-slate-100 space-y-2">
                        <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">Products</div>
                        {order.items.map((item, idx) => (
                          <div key={idx} className="flex items-center justify-between text-sm py-1 border-b border-slate-200/50 last:border-0">
                            <div>
                              <span className="font-bold text-slate-800 capitalize">{item.product}</span>
                              <span className="text-xs text-slate-500 ml-2">({item.quantity} {item.unit})</span>
                            </div>
                            <div className="text-right">
                              <span className="font-semibold text-slate-900">₹{item.price.toFixed(2)}</span>
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs text-slate-500">
                        <div className="flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-slate-400" />
                          <span>{order.orderDate}</span>
                        </div>
                        <div className="flex gap-2">
                          <button
                            onClick={() => handleToggleStatus(order.id)}
                            className="text-emerald-600 hover:text-emerald-800 font-semibold underline"
                          >
                            Mark Fulfilled
                          </button>
                          <button
                            onClick={() => handleDeleteOrder(order.id)}
                            className="text-rose-500 hover:text-rose-700 font-medium"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )
            ) : (
              /* Order History / Archive */
              fulfilledOrders.length === 0 ? (
                <div className="text-center py-16 bg-white rounded-3xl border border-slate-200 shadow-xs p-8">
                  <div className="w-16 h-16 bg-slate-100 text-slate-400 rounded-full flex items-center justify-center mx-auto mb-4">
                    <History className="w-8 h-8" />
                  </div>
                  <h3 className="text-lg font-bold text-slate-800 mb-1">No Archived Orders</h3>
                  <p className="text-sm text-slate-500 max-w-sm mx-auto mb-6">
                    Fulfilled transactions will be archived here automatically for previous days and records.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {fulfilledOrders.map((order) => (
                    <div
                      key={order.id}
                      className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs hover:shadow-md transition-all flex flex-col justify-between space-y-4 opacity-95"
                    >
                      <div className="flex items-start justify-between">
                        <div className="space-y-1">
                          <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full">
                            Archived Order #{order.id.slice(-6)}
                          </span>
                          <div className="flex items-center gap-2 mt-2">
                            <button
                              onClick={() => handleToggleStatus(order.id)}
                              className="text-xs px-3 py-1 rounded-full font-bold transition-all cursor-pointer bg-emerald-100 text-emerald-800 hover:bg-emerald-200"
                              title="Click to mark as pending"
                            >
                              {order.status}
                            </button>
                          </div>
                        </div>
                        <div className="text-right">
                          <span className="text-xs text-slate-400 block">Grand Total</span>
                          <span className="text-lg font-bold text-emerald-600">₹{order.grandTotal.toFixed(2)}</span>
                        </div>
                      </div>

                      {/* Line Items Table/List */}
                      <div className="bg-slate-50 rounded-xl p-3 border border-slate-100 space-y-2">
                        <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">Products</div>
                        {order.items.map((item, idx) => (
                          <div key={idx} className="flex items-center justify-between text-sm py-1 border-b border-slate-200/50 last:border-0">
                            <div>
                              <span className="font-bold text-slate-800 capitalize">{item.product}</span>
                              <span className="text-xs text-slate-500 ml-2">({item.quantity} {item.unit})</span>
                            </div>
                            <div className="text-right">
                              <span className="font-semibold text-slate-900">₹{item.price.toFixed(2)}</span>
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs text-slate-500">
                        <div className="flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-slate-400" />
                          <span>{order.orderDate}</span>
                        </div>
                        <div className="flex gap-2">
                          <button
                            onClick={() => handleToggleStatus(order.id)}
                            className="text-amber-600 hover:text-amber-800 font-semibold underline"
                          >
                            Reopen (Pending)
                          </button>
                          <button
                            onClick={() => handleDeleteOrder(order.id)}
                            className="text-rose-500 hover:text-rose-700 font-medium"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )
            )}
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="bg-white border-t border-slate-200 py-4 text-center text-xs text-slate-500">
        <p>Dukaan AI • Powered by Gemini AI & Speech Recognition</p>
      </footer>
    </div>
  );
}
