const workflowSteps = [
  ["1 项目", "新建、保存、另存项目，或载入示例包装。"],
  ["2 盒型", "选择盒型，设置长、宽、高、纸张与膜面。"],
  ["3 印刷图", "导入整版稿或分面图。批量导入时先核对面名，也可拖入单个面。按住 Alt 可临时关闭吸附。"],
  ["4 工艺", "选择烫金、玫瑰金、烫银或局部 UV，并编辑黑白工艺蒙版。"],
  ["5 AI", "整理包装提示词、生成平面设计图，再应用到指定包装面。"],
  ["6 导出", "核对有效 DPI、出血和文字位置，分别输出印刷净稿、矢量刀模与客户效果图。"],
];

export function HelpModal({ onClose }) {
  return (
    <div className="modal-backdrop help-backdrop" role="presentation" onClick={onClose}>
      <section className="help-modal" role="dialog" aria-modal="true" aria-labelledby="help-title" onClick={(event) => event.stopPropagation()}>
        <header className="help-modal-header">
          <div>
            <span>HELP CENTER</span>
            <h2 id="help-title">帮助与快捷键</h2>
            <p>从建立包装项目到导出生产文件的完整操作说明。</p>
          </div>
          <button type="button" onClick={onClose} aria-label="关闭帮助" title="关闭">×</button>
        </header>

        <div className="help-modal-body">
          <section className="help-section help-section-wide help-start">
            <div className="help-section-title"><span>01</span><h3>快速开始</h3></div>
            <ol>
              <li><strong>设置盒型尺寸</strong><span>进入“盒型”，选择结构并填写实际毫米尺寸。</span></li>
              <li><strong>上传六面印刷图</strong><span>进入“印刷图”，选择包装面后上传 PNG 或 JPG，可调整缩放与位置。</span></li>
              <li><strong>检查并导出</strong><span>拖动 3D 模型检查各面衔接，确认无误后在“导出”中选择所需文件。</span></li>
            </ol>
          </section>

          <section className="help-section help-section-wide">
            <div className="help-section-title"><span>02</span><h3>六步工作流</h3></div>
            <div className="help-workflow">
              {workflowSteps.map(([title, description]) => <div key={title}><strong>{title}</strong><p>{description}</p></div>)}
            </div>
          </section>

          <section className="help-section">
            <div className="help-section-title"><span>03</span><h3>3D 预览</h3></div>
            <ul>
              <li>按住鼠标左键拖动：旋转包装模型。</li>
              <li>滚动鼠标滚轮：放大或缩小视图。</li>
              <li>点击包装面：同步选择对应印刷面或工艺面。</li>
              <li>用正视、顶视和等轴测检查盒面。点「复位」恢复默认视角。</li>
              <li>分屏中的箭头指向文字上方，小面可悬停查看朝向。箭头不会印在成品上。</li>
              <li>修改尺寸时，输入完成后按 Enter 或点击输入框外确认。</li>
            </ul>
          </section>

          <section className="help-section">
            <div className="help-section-title"><span>04</span><h3>AI 生成</h3></div>
            <ul>
              <li>包装助手用于整理方向、六面文案、工艺建议和印前检查。</li>
              <li>生图支持豆包 Seedream 和兼容 OpenAI 协议的图像接口。</li>
              <li>API Key 仅保存在当前电脑，不会写入项目导出文件。</li>
              <li>生成后先预览，可保存原图，也可选择目标包装面再应用。</li>
              <li>AI 图片仍需人工检查文字、商标、尺寸和印刷可行性。</li>
            </ul>
          </section>

          <section className="help-section">
            <div className="help-section-title"><span>05</span><h3>工艺与蒙版</h3></div>
            <ul>
              <li>必须先为当前包装面上传印刷图，才能叠加工艺效果。</li>
              <li>工艺蒙版中白色代表施加工艺，黑色代表不施加工艺。</li>
              <li>可使用画笔、橡皮、矩形和椭圆编辑局部区域。</li>
              <li>烫金、玫瑰金、烫银和局部 UV 会真实写入 3D 预览及 GLB。</li>
              <li>工艺强度只调整预览观感，不替代印厂的实际工艺参数。</li>
            </ul>
          </section>

          <section className="help-section">
            <div className="help-section-title"><span>06</span><h3>导出文件</h3></div>
            <dl>
              <div><dt>四色 PDF</dt><dd>纯图案用于制版，带刀线版本只供对位。裁切为青色实线，压痕为品红虚线。需要刀线时可另导矢量刀模。</dd></div>
              <div><dt>预检</dt><dd>查看低于 300 DPI、出血留白和文字靠线的区域。位图及转曲文字需人工复核。确认风险后可继续导出。</dd></div>
              <div><dt>4K PNG</dt><dd>当前视角的棚拍或透明效果图，长边 3840 像素。可在「高清 3D 效果图」选底色。</dd></div>
              <div><dt>多视角 PNG</dt><dd>批量输出主视角、正面、顶视和背面。</dd></div>
              <div><dt>GLB</dt><dd>包含盒型、印刷贴图及有效工艺蒙版，可用 Blender、Windows 3D Viewer 等打开。</dd></div>
              <div><dt>客户交付包 ZIP</dt><dd>包含渲染图、3D 模型、项目 JSON、贴图及说明文件。</dd></div>
              <div><dt>项目 JSON</dt><dd>桌面版在「…」点「保存便携工程」即可内嵌原图。换电脑后用 Ctrl+O 继续编辑。</dd></div>
            </dl>
          </section>

          <section className="help-section">
            <div className="help-section-title"><span>07</span><h3>快捷键</h3></div>
            <div className="help-shortcuts">
              {window.packagingStudioDesktop && <p><span><kbd>Ctrl</kbd><i>+</i><kbd>N</kbd> / <kbd>W</kbd></span><em>新建项目 / 关闭当前项目标签</em></p>}
              <p><span><kbd>Ctrl</kbd><i>+</i><kbd>O</kbd></span><em>打开可编辑源文件 ZIP 或项目 JSON</em></p>
              <p><span><kbd>Ctrl</kbd><i>+</i><kbd>S</kbd></span><em>保存当前项目</em></p>
              <p><span><kbd>Ctrl</kbd><i>+</i><kbd>Shift</kbd><i>+</i><kbd>S</kbd></span><em>另存为独立副本</em></p>
              <p><span><kbd>Ctrl</kbd><i>+</i><kbd>Z</kbd></span><em>撤销上一步项目修改</em></p>
              <p><span><kbd>Ctrl</kbd><i>+</i><kbd>Y</kbd></span><em>重做已撤销的修改，也可按 Ctrl+Shift+Z</em></p>
              <p><span><kbd>Ctrl</kbd><i>+</i><kbd>Shift</kbd><i>+</i><kbd>E</kbd></span><em>打开导出设置</em></p>
              <p><span><kbd>?</kbd></span><em>打开帮助</em></p>
              <p><span><kbd>Esc</kbd></span><em>关闭菜单或弹窗</em></p>
            </div>
          </section>

          <section className="help-section">
            <div className="help-section-title"><span>08</span><h3>常见问题</h3></div>
            <details><summary>为什么包装面是空白的？</summary><p>当前面还没有印刷图。进入“印刷图”，选择对应包装面后上传图片。</p></details>
            <details><summary>为什么工艺效果没有显示？</summary><p>检查当前面是否已有印刷图和有效的黑白工艺蒙版，并确认工艺强度不为零。</p></details>
            <details><summary>为什么 AI 生成失败？</summary><p>检查服务商、接口地址、模型名称和 API Key 是否属于同一平台，并确认账户已开通对应模型。</p></details>
            <details><summary>导出的 GLB 为什么颜色不同？</summary><p>不同 3D 软件的灯光和色彩管理不同。印刷颜色应以源文件和打样结果为准。</p></details>
          </section>
        </div>
      </section>
    </div>
  );
}
