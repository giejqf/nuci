# SPDX-License-Identifier: Apache-2.0
#
# NuCI app: statistics (apps/nuci-app-statistics).

include $(TOPDIR)/rules.mk

NUCI_APP_ID:=statistics
NUCI_APP_TITLE:=NuCI app: statistics (collectd)
NUCI_APP_DEPENDS:=+collectd +collectd-mod-rrdtool +rrdtool1 +collectd-mod-cpu +collectd-mod-memory +collectd-mod-load +collectd-mod-interface +collectd-mod-df
PKG_VERSION:=0.6.0
PKG_RELEASE:=1

include ../nuci-app.mk

$(eval $(call BuildPackage,$(PKG_NAME)))
