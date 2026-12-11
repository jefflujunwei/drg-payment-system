<template>
  <div class="echart-card">
    <div v-if="title" class="echart-header">
      <div class="echart-title">
        <span class="title-bar"></span>
        <span>{{ title }}</span>
        <span v-if="subtitle" class="echart-subtitle">{{ subtitle }}</span>
      </div>
      <div class="echart-actions">
        <slot name="extra"></slot>
        <el-tooltip content="放大查看">
          <el-button link type="primary" size="small" @click="openZoom">
            <el-icon><FullScreen /></el-icon>
          </el-button>
        </el-tooltip>
        <el-tooltip content="下载图片 (PNG)">
          <el-button link type="primary" size="small" @click="downloadPng">
            <el-icon><Download /></el-icon>
          </el-button>
        </el-tooltip>
      </div>
    </div>
    <div ref="chartEl" :style="{ width: '100%', height: height }"></div>

    <el-dialog v-model="zoomVisible" :title="title || '图表放大查看'" width="86%" top="5vh" destroy-on-close @opened="renderZoomChart">
      <div ref="zoomChartEl" style="width: 100%; height: 68vh"></div>
      <template #footer>
        <el-button type="primary" @click="downloadPng">下载高清 PNG</el-button>
        <el-button @click="zoomVisible = false">关闭</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, watch, onMounted, onBeforeUnmount, nextTick } from 'vue';
import * as echarts from 'echarts';
import { FullScreen, Download } from '@element-plus/icons-vue';

const props = withDefaults(
  defineProps<{
    title?: string;
    subtitle?: string;
    option: Record<string, any>;
    height?: string;
  }>(),
  { height: '300px' }
);

const emit = defineEmits<{ (e: 'chart-click', params: any): void }>();

const chartEl = ref<HTMLElement | null>(null);
const zoomChartEl = ref<HTMLElement | null>(null);
const zoomVisible = ref(false);
let chart: echarts.ECharts | null = null;
let zoomChart: echarts.ECharts | null = null;
let ro: ResizeObserver | null = null;
let rafId = 0;

function hasValidOption() {
  return props.option && typeof props.option === 'object' && Object.keys(props.option).length > 0;
}

function renderMain() {
  if (!chartEl.value || !hasValidOption()) return;
  const w = chartEl.value.clientWidth;
  const h = chartEl.value.clientHeight;
  if (w < 80 || h < 40) return; // Wait until hidden tab or drawer becomes visible
  if (!chart) {
    chart = echarts.init(chartEl.value);
    chart.on('click', (params) => emit('chart-click', params));
  }
  chart.setOption(props.option, true);
  chart.resize();
}

function scheduleResize() {
  if (rafId) cancelAnimationFrame(rafId);
  rafId = requestAnimationFrame(() => {
    rafId = 0;
    if (!chartEl.value) return;
    const w = chartEl.value.clientWidth;
    const h = chartEl.value.clientHeight;
    if (w < 80 || h < 40) return;
    if (!chart) {
      renderMain();
    } else {
      chart.resize();
    }
  });
}

function renderZoomChart() {
  nextTick(() => {
    if (!zoomChartEl.value || !hasValidOption()) return;
    if (zoomChart) {
      zoomChart.dispose();
      zoomChart = null;
    }
    zoomChart = echarts.init(zoomChartEl.value);
    zoomChart.setOption(props.option, true);
  });
}

function openZoom() {
  zoomVisible.value = true;
}

function downloadPng() {
  const target = zoomVisible.value && zoomChart ? zoomChart : chart;
  if (!target) return;
  const url = target.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: '#ffffff' });
  const a = document.createElement('a');
  a.href = url;
  a.download = `${props.title || 'chart'}.png`;
  a.click();
}

const onResize = () => {
  scheduleResize();
  zoomChart?.resize();
};

onMounted(() => {
  renderMain();
  if (chartEl.value && typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(() => scheduleResize());
    ro.observe(chartEl.value);
  }
  window.addEventListener('resize', onResize);
});

watch(
  () => props.option,
  () => nextTick(renderMain),
  { deep: true }
);

onBeforeUnmount(() => {
  if (rafId) cancelAnimationFrame(rafId);
  ro?.disconnect();
  ro = null;
  window.removeEventListener('resize', onResize);
  chart?.dispose();
  zoomChart?.dispose();
});
</script>

<style scoped>
.echart-card {
  background: #ffffff;
  border: 1px solid #e6ebf5;
  border-radius: 6px;
  padding: 12px 14px;
}
.echart-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
}
.echart-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  font-weight: 600;
  color: #1f2937;
}
.title-bar {
  width: 3px;
  height: 14px;
  background: var(--drg-primary, #1f6feb);
  border-radius: 2px;
}
.echart-subtitle {
  font-size: 12px;
  font-weight: 400;
  color: #6b7280;
}
.echart-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}
</style>
