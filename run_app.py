import webview

if __name__ == '__main__':
    # 创建一个原生桌面窗口，加载本地的 index.html
    webview.create_window('新西兰出租房财务管家', 'index.html', width=1100, height=850)
    webview.start()