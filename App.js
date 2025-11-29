import React, { useState, useEffect, useRef } from 'react';
import { StyleSheet, Text, View, TextInput, TouchableOpacity, SafeAreaView, ActivityIndicator, Alert, ScrollView, StatusBar } from 'react-native';
import { WebView } from 'react-native-webview';
import * as Clipboard from 'expo-clipboard';
import * as SecureStore from 'expo-secure-store';
import { verifyClaim } from './gemini';

// Script to auto-scrape tweet content
const SCRAPE_SCRIPT = `
(function() {
  if (window.MimasAIScraperInjected) return;
  window.MimasAIScraperInjected = true;

  const getTweetText = (article) => {
    const textNode = article.querySelector('[data-testid="tweetText"]');
    return textNode ? textNode.innerText : article.innerText;
  };

  const getTweetAuthor = (article) => {
    try {
      const userElement = article.querySelector('[data-testid="User-Name"]');
      if (!userElement) return { handle: 'unknown', verified: false, name: 'Unknown' };
      const text = userElement.innerText;
      const lines = text.split('\\n');
      const name = lines[0] || 'Unknown';
      const handle = lines.find(l => l.startsWith('@')) || 'unknown';
      const verifiedIcon = userElement.querySelector('svg[data-testid="icon-verified"]');
      return { name, handle, verified: !!verifiedIcon };
    } catch (e) { return { handle: 'unknown', verified: false, name: 'Unknown' }; }
  };

  const findAndSendTweet = () => {
    const article = document.querySelector('article[data-testid="tweet"]');
    if (article) {
      const text = getTweetText(article);
      const author = getTweetAuthor(article);
      
      // Send data to RN
      window.ReactNativeWebView.postMessage(JSON.stringify({
        type: 'TWEET_CONTENT',
        payload: { text, author }
      }));
      return true;
    }
    return false;
  };

  // Poll for tweet
  const interval = setInterval(() => {
    if (findAndSendTweet()) {
      clearInterval(interval);
    }
  }, 1000);

  // Stop polling after 30 seconds
  setTimeout(() => clearInterval(interval), 30000);
})();
`;

export default function App() {
  const [apiKey, setApiKey] = useState(null);
  const [tempApiKey, setTempApiKey] = useState('');
  const [url, setUrl] = useState(null);
  const [inputUrl, setInputUrl] = useState('');
  const [status, setStatus] = useState('idle'); // idle, scraping, analyzing, result
  const [result, setResult] = useState(null);
  const webViewRef = useRef(null);

  useEffect(() => {
    checkApiKey();
  }, []);

  const checkApiKey = async () => {
    const key = await SecureStore.getItemAsync('gemini_api_key');
    if (key) setApiKey(key);
  };

  const saveApiKey = async () => {
    if (tempApiKey.trim().length > 0) {
      await SecureStore.setItemAsync('gemini_api_key', tempApiKey);
      setApiKey(tempApiKey);
    } else {
      Alert.alert("Error", "Please enter a valid API key");
    }
  };

  const handlePaste = async () => {
    const content = await Clipboard.getStringAsync();
    if (content) setInputUrl(content);
  };

  const handleVerify = () => {
    if (inputUrl && (inputUrl.includes('x.com') || inputUrl.includes('twitter.com'))) {
      setUrl(inputUrl);
      setStatus('scraping');
      setResult(null);
    } else {
      Alert.alert("Invalid Link", "Please enter a valid X.com link");
    }
  };

  const handleWebViewMessage = async (event) => {
    try {
      const data = JSON.parse(event.nativeEvent.data);
      if (data.type === 'TWEET_CONTENT') {
        setStatus('analyzing');
        const { text, author } = data.payload;

        // Call Gemini
        const analysis = await verifyClaim({ text, author }, apiKey);
        setResult(analysis);
        setStatus('result');
      }
    } catch (e) {
      console.error("Error handling message", e);
      setStatus('idle');
      Alert.alert("Error", "Failed to analyze tweet.");
    }
  };

  const reset = () => {
    setStatus('idle');
    setUrl(null);
    setResult(null);
  };

  // Render Result View
  const renderResult = () => {
    if (!result) return null;

    const v = result.verdict ? result.verdict.toLowerCase() : "";
    let color = '#9ca3af';
    if (v.includes('true') && !v.includes('likely')) color = '#22c55e';
    else if (v.includes('likely true')) color = '#eab308';
    else if (v.includes('likely false')) color = '#f97316';
    else if (v.includes('false')) color = '#ef4444';

    return (
      <ScrollView contentContainerStyle={styles.resultContainer}>
        <View style={styles.card}>
          <View style={styles.gaugeContainer}>
            <View style={[styles.gaugeCircle, { borderColor: color }]}>
              <Text style={[styles.gaugeText, { color }]}>{result.verdict}</Text>
            </View>
          </View>

          <Text style={[styles.verdictTitle, { color }]}>{result.verdict}</Text>

          <View style={styles.summaryBox}>
            <Text style={styles.summaryText}>{result.summary}</Text>
          </View>
        </View>

        <TouchableOpacity style={styles.button} onPress={reset}>
          <Text style={styles.buttonText}>Check Another</Text>
        </TouchableOpacity>
      </ScrollView>
    );
  };

  if (!apiKey) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.content}>
          <Text style={styles.title}>Welcome to MimasAI</Text>
          <Text style={styles.subtitle}>Please enter your Gemini API Key to continue.</Text>
          <TextInput
            style={styles.input}
            placeholder="Gemini API Key"
            placeholderTextColor="#9ca3af"
            value={tempApiKey}
            onChangeText={setTempApiKey}
            secureTextEntry
          />
          <TouchableOpacity style={styles.button} onPress={saveApiKey}>
            <Text style={styles.buttonText}>Save Key</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" />
      {/* WebView for Scraping - Visible for debugging/login */}
      {status === 'scraping' && url && (
        <View style={{ flex: 1, width: '100%', marginBottom: 20 }}>
          <Text style={{ textAlign: 'center', marginBottom: 5, color: '#6b7280', fontSize: 12 }}>
            Loading Tweet... (Please log in if asked)
          </Text>
          <WebView
            ref={webViewRef}
            source={{ uri: url }}
            injectedJavaScript={SCRAPE_SCRIPT}
            onMessage={handleWebViewMessage}
            originWhitelist={['*']}
            javaScriptEnabled={true}
            domStorageEnabled={true}
            onShouldStartLoadWithRequest={(request) => {
              const { url } = request;
              if (!url.startsWith('http://') && !url.startsWith('https://')) return false;
              return true;
            }}
            userAgent="Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1"
          />
          <TouchableOpacity
            style={[styles.button, { backgroundColor: '#ef4444', marginTop: 10 }]}
            onPress={reset}
          >
            <Text style={styles.buttonText}>Cancel</Text>
          </TouchableOpacity>
        </View>
      )}

      <View style={styles.header}>
        <Text style={styles.headerTitle}>MimasAI</Text>
      </View>

      {status === 'idle' && (
        <View style={styles.content}>
          <Text style={styles.subtitle}>Enter an X.com link to verify</Text>
          <View style={styles.inputContainer}>
            <TextInput
              style={styles.urlInput}
              placeholder="https://x.com/..."
              placeholderTextColor="#9ca3af"
              value={inputUrl}
              onChangeText={setInputUrl}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <TouchableOpacity style={styles.pasteButton} onPress={handlePaste}>
              <Text style={styles.pasteButtonText}>Paste</Text>
            </TouchableOpacity>
          </View>
          <TouchableOpacity style={styles.button} onPress={handleVerify}>
            <Text style={styles.buttonText}>Verify Tweet</Text>
          </TouchableOpacity>

          <TouchableOpacity style={[styles.button, styles.secondaryButton]} onPress={async () => {
            await SecureStore.deleteItemAsync('gemini_api_key');
            setApiKey(null);
          }}>
            <Text style={[styles.buttonText, styles.secondaryButtonText]}>Reset API Key</Text>
          </TouchableOpacity>
        </View>
      )}

      {status === 'analyzing' && (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#2563eb" />
          <Text style={styles.loadingText}>Analyzing with Gemini...</Text>
        </View>
      )}

      {status === 'result' && renderResult()}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000000' },
  header: { padding: 20, paddingTop: 10, alignItems: 'center', borderBottomWidth: 1, borderBottomColor: '#374151', backgroundColor: '#000000' },
  headerTitle: { fontSize: 20, fontWeight: 'bold', color: '#ffffff' },
  content: { padding: 20, alignItems: 'center', justifyContent: 'center', flex: 1 },
  title: { fontSize: 28, fontWeight: 'bold', marginBottom: 10, color: '#ffffff' },
  subtitle: { fontSize: 16, color: '#9ca3af', marginBottom: 20, textAlign: 'center' },
  input: { width: '100%', backgroundColor: '#1f2937', padding: 15, borderRadius: 10, borderWidth: 1, borderColor: '#374151', marginBottom: 20, color: 'white' },
  inputContainer: { flexDirection: 'row', width: '100%', marginBottom: 20, gap: 10 },
  urlInput: { flex: 1, backgroundColor: '#1f2937', padding: 15, borderRadius: 10, borderWidth: 1, borderColor: '#374151', color: 'white' },
  pasteButton: { backgroundColor: '#374151', padding: 15, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  pasteButtonText: { color: '#e5e7eb', fontWeight: '600' },
  button: { width: '100%', backgroundColor: '#2563eb', padding: 15, borderRadius: 10, alignItems: 'center', marginBottom: 10 },
  buttonText: { color: 'white', fontSize: 16, fontWeight: '600' },
  secondaryButton: { backgroundColor: 'transparent', borderWidth: 1, borderColor: '#ef4444', marginTop: 20 },
  secondaryButtonText: { color: '#ef4444' },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { marginTop: 20, fontSize: 16, color: '#9ca3af' },
  resultContainer: { padding: 20, alignItems: 'center' },
  card: { backgroundColor: '#111827', borderRadius: 16, padding: 24, width: '100%', alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.3, shadowRadius: 4, elevation: 3, marginBottom: 20, borderWidth: 1, borderColor: '#374151' },
  gaugeContainer: { marginBottom: 20 },
  gaugeCircle: { width: 120, height: 120, borderRadius: 60, borderWidth: 8, justifyContent: 'center', alignItems: 'center' },
  gaugeText: { fontSize: 16, fontWeight: 'bold', textAlign: 'center' },
  verdictTitle: { fontSize: 24, fontWeight: 'bold', marginBottom: 16 },
  summaryBox: { backgroundColor: '#1f2937', padding: 16, borderRadius: 8, width: '100%', borderWidth: 1, borderColor: '#374151' },
  summaryText: { fontSize: 16, color: '#e5e7eb', lineHeight: 24 },
});
