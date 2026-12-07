import React, { useState } from 'react';
import { Check, Copy, Download, FileCode2, FolderArchive } from 'lucide-react';
import { PYTHON_PROJECT_FILES } from '../lib/pythonTemplates';
import { createZipBlob } from '../lib/zipExport';

export const PythonCodeView: React.FC = () => {
  const [selectedFilename, setSelectedFilename] = useState<string>(PYTHON_PROJECT_FILES[0].filename);
  const [copied, setCopied] = useState<boolean>(false);

  const activeFile =
    PYTHON_PROJECT_FILES.find((f) => f.filename === selectedFilename) ?? PYTHON_PROJECT_FILES[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleDownload = (filename: string, code: string) => {
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadZip = () => {
    const zipBlob = createZipBlob(
      PYTHON_PROJECT_FILES.map((f) => ({ name: f.filename, content: f.code }))
    );
    const url = URL.createObjectURL(zipBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'sentinel-atm-streamlit.zip';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-200 pb-6">
        <div className="max-w-2xl">
          <p className="text-xs font-medium text-sky-700 mb-1.5">
            Streamlit Deployment Bundle · Python 3.11+ · SQLite · scikit-learn · statsmodels
          </p>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
            Streamlit App & Python Modules
          </h1>
          <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
            Download the complete Streamlit bundle (<code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">app.py</code> + ML modules) to run locally with <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">streamlit run app.py</code> or deploy directly on Streamlit Community Cloud.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            onClick={() => handleDownload(activeFile.filename, activeFile.code)}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Download {activeFile.filename}
          </button>
          <button
            onClick={handleDownloadZip}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium whitespace-nowrap shrink-0"
          >
            <FolderArchive className="w-3.5 h-3.5" />
            Download Streamlit ZIP
          </button>
        </div>
      </div>

      {/* 3-Step Streamlit Deploy Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 md:grid-cols-3 gap-6 text-xs">
        <div>
          <p className="font-semibold text-slate-900 mb-1">01. Download & Extract ZIP</p>
          <p className="text-slate-600 leading-relaxed">
            Extract <span className="font-mono text-slate-800">sentinel-atm-streamlit.zip</span> into a folder and install dependencies with <span className="font-mono text-slate-800">pip install -r requirements.txt</span>.
          </p>
        </div>
        <div>
          <p className="font-semibold text-slate-900 mb-1">02. Run Locally</p>
          <p className="text-slate-600 leading-relaxed">
            Start the Streamlit server locally using <span className="font-mono text-slate-800">streamlit run app.py</span> to test the SQLite ledger and ML tabs.
          </p>
        </div>
        <div>
          <p className="font-semibold text-slate-900 mb-1">03. Deploy on Streamlit Cloud</p>
          <p className="text-slate-600 leading-relaxed">
            Push the extracted files to a GitHub repository, connect it at <span className="font-mono text-slate-800">share.streamlit.io</span>, and set main file to <span className="font-mono text-slate-800">app.py</span>.
          </p>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* File Tree */}
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
          <p className="text-xs font-semibold text-slate-500 px-2.5 py-1.5">Streamlit Bundle Files</p>
          {PYTHON_PROJECT_FILES.map((file) => {
            const active = file.filename === activeFile.filename;
            return (
              <button
                key={file.filename}
                onClick={() => setSelectedFilename(file.filename)}
                className={`w-full text-left px-3 py-2.5 rounded-lg transition-colors flex items-start gap-2.5 ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'hover:bg-slate-50 text-slate-700'
                }`}
              >
                <FileCode2
                  className={`w-4 h-4 mt-0.5 shrink-0 ${
                    active ? 'text-sky-400' : 'text-slate-400'
                  }`}
                />
                <div className="min-w-0">
                  <p className="font-mono text-xs font-medium truncate">{file.filename}</p>
                  <p
                    className={`text-[11px] mt-0.5 line-clamp-1 ${
                      active ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    {file.title}
                  </p>
                </div>
              </button>
            );
          })}
        </aside>

        {/* Source Viewer */}
        <section className="lg:col-span-8 bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="font-mono text-xs font-medium text-white">{activeFile.filename}</p>
              <p className="text-xs text-slate-400 truncate mt-0.5">{activeFile.summary}</p>
            </div>
            <button
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy Code'}
            </button>
          </div>
          <pre className="p-5 overflow-x-auto text-xs font-mono leading-relaxed text-slate-200 max-h-[640px]">
            <code>{activeFile.code}</code>
          </pre>
        </section>
      </div>
    </div>
  );
};
